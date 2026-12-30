/**
 * Boss & Dismantle Gate (Wave 3.2A migration) — multi-part boss HP reconciliation (solo / co-op),
 * the tick-start 75% SubHp core armor snapshot, the hardpoints-first smart-bomb budget
 * (`BossRuntimeState.bombDamageCapSub`), boss-kill precedence over the 5_400-tick timeout, Full
 * Dismantle payouts in pure Score (+50% hardpoint Score with Ace Telemetry, `+1` Module reroll capped
 * at 3, zero Salvage / Blueprint rewards) and the anti-camp thermal flak orbs.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { SystemModuleId } from '@content/systemModules';
import { BGM_BOSS_SECTOR, type ContentRegistry, type SectorDef, type WeaponId } from '@content/types';
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  COOP_BOSS_HP_SCALE_BPS,
  FX_SCALE,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR1_BOSS_TIMEOUT_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import { divTrunc, fxHypot, scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, allocPlayerShot, type EnemyBulletSlot, type EnemySlot, type HazardSlot, type PlayerShotSlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { snapshotBossArmorAtTickStart, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import {
  getLiveOverhaulContext,
  stepBombsAndDeathbombs,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { stepWorld } from '@sim/step';
import { MAX_MODULE_REROLLS, installPilotModules } from '@sim/systems/refitOffer';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const BOSS_ID = 'boss_s1_colossus' as const;
const CORE_HP_SUB = 420_000;
const TURRET_HP_SUB = 65_000;
const SOLO_TOTAL_HP_SUB = CORE_HP_SUB + 4 * TURRET_HP_SUB;
const COLOSSUS_BOMB_CAP_SUB = 23_800;
/** `BOSS_HARDPOINT_SCORE` (2_500) + the Colossus turret `scoreReward` (4), paid in pure Score. */
const COLOSSUS_TURRET_SCORE = 2_504;
const COLOSSUS_CORE_SCORE = 185;
const COLOSSUS_TIMEOUT_SCORE = 92;
const COLOSSUS_DISMANTLE_BONUS = 15;

/** Sector 1 with every scripted spawn removed so only the spawned boss exists. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const REGISTRY: ContentRegistry = createTestRegistry({
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
  bosses: {
    ...CONTENT_REGISTRY.bosses,
    boss_s1_colossus: {
      ...CONTENT_REGISTRY.bosses.boss_s1_colossus,
      parts: CONTENT_REGISTRY.bosses.boss_s1_colossus.parts.map((p) => ({ ...p, activeFromPhase: 0 })),
    },
  },
});

type Mode = 'solo' | 'coop';

interface WorldOpts {
  readonly mode?: Mode;
  readonly weaponId?: WeaponId;
  readonly modules?: readonly SystemModuleId[];
  readonly p2Modules?: readonly SystemModuleId[];
  readonly arcadePure?: boolean;
  readonly runKind?: 'campaign' | 'boss_practice' | 'drop_in';
}

function makeWorld(opts: WorldOpts = {}): WorldState {
  const mode = opts.mode ?? 'solo';
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const init = createV07WorldInit({
    seed: 1,
    sectorId: 'sec_1_emerald_foothills',
    registry: REGISTRY,
    weapons: [weaponId, mode === 'coop' ? weaponId : null],
    mode,
    arcadePure: opts.arcadePure ?? false,
    runKind: opts.runKind ?? 'campaign',
  });
  const world = createWorldState(init);
  if (opts.modules !== undefined && opts.modules.length > 0) installPilotModules(world.players[0], opts.modules, REGISTRY);
  if (opts.p2Modules !== undefined && opts.p2Modules.length > 0) installPilotModules(world.players[1], opts.p2Modules, REGISTRY);
  return world;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function p1(world: WorldState): PlayerState {
  return at(world.players, 0);
}

function spawnBullet(world: WorldState, x: number, y: number): EnemyBulletSlot {
  const index = allocEnemyBullet(world);
  const b = at(world.pools.enemyBullets, index);
  b.x = x;
  b.y = y;
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
  return b;
}

function bossParts(world: WorldState): EnemySlot[] {
  const out: EnemySlot[] = [];
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null) out.push(slot);
  }
  return out;
}

function coreSlot(world: WorldState): EnemySlot {
  const core = bossParts(world).find((e) => e.uid === world.boss.coreUid);
  if (core === undefined) throw new Error('boss core slot missing');
  return core;
}

function turretSlots(world: WorldState): EnemySlot[] {
  return bossParts(world).filter((e) => e.uid !== world.boss.coreUid);
}

function totalBossHpSub(world: WorldState): number {
  return bossParts(world).reduce((sum, e) => sum + e.maxHpSub, 0);
}

function totalBossDamageSub(world: WorldState): number {
  return bossParts(world).reduce((sum, e) => sum + (e.maxHpSub - e.hpSub), 0);
}

function activeBullets(world: WorldState): number {
  let count = 0;
  for (const b of world.pools.enemyBullets) if (b.active) count += 1;
  return count;
}

function eventTypes(world: WorldState): string[] {
  const out: string[] = [];
  for (let i = 0; i < world.events.count; i++) out.push(at(world.events.events, i).type);
  return out;
}

function spawnBossWorld(mode: Mode = 'solo', opts: WorldOpts = {}): WorldState {
  const world = makeWorld({ ...opts, mode });
  spawnBoss(world, BOSS_ID, REGISTRY);
  return world;
}

/** A stationary player shot placed right on the boss core (`pierce` = innate pierce charges). */
function shootCore(world: WorldState, damageSub: number, pierce = 0): PlayerShotSlot {
  const core = coreSlot(world);
  const index = allocPlayerShot(world);
  const s = at(world.pools.playerShots, index);
  s.pilot = 0;
  s.weaponId = 'wpn_beam';
  s.weaponLevel = 1;
  s.x = core.x;
  s.y = core.y;
  s.prevX = core.x;
  s.prevY = core.y;
  s.originX = core.x;
  s.originY = core.y;
  s.radiusFx = 256;
  s.damageSub = damageSub;
  s.pierceRemaining = pierce;
  s.maxAgeTicks = 10;
  s.rangeFx = 92_160;
  s.spawnedTick = world.tick - 1;
  return s;
}

function damagePass(world: WorldState): void {
  stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
}

function detonateBomb(world: WorldState): void {
  const p = p1(world);
  p.bombs = 1;
  stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], REGISTRY);
  stepBombsAndDeathbombs(world, [0, 0], [0, 0], REGISTRY);
}

/** The v0.7 economy is pure Score: exactly these keys, nothing Salvage / Blueprint / Fragment shaped. */
function expectPureScoreEconomy(world: WorldState): void {
  expect(Object.keys(world.economy).sort()).toEqual(
    ['bankedRewards', 'extendsAwarded', 'fullDismantles', 'grazeMomentumBps', 'medalChainBps', 'noHitSectors', 'rawMedalsCollected', 'score', 'shatterDebtBps', 'trueClear'],
  );
  expect(Object.keys(world.economy.bankedRewards).sort()).toEqual(['clearedBossIds', 'reachedBossIds', 'trueClear']);
  expect(JSON.stringify(world.economy)).not.toMatch(/salvage|blueprint|fragment|chassis_|airframeId|loadout/i);
}

/* ------------------------------------------------------------------ */
/* Exact HP reconciliation                                             */
/* ------------------------------------------------------------------ */

describe('boss HP reconciliation', () => {
  it('solo Colossus is 420_000 core + 4 x 65_000 turrets = 680_000 SubHp (6,800 HP)', () => {
    const world = spawnBossWorld('solo');
    expect(coreSlot(world).maxHpSub).toBe(CORE_HP_SUB);
    expect(world.boss.coreMaxHpSub).toBe(CORE_HP_SUB);
    expect(turretSlots(world).map((t) => t.maxHpSub)).toEqual([TURRET_HP_SUB, TURRET_HP_SUB, TURRET_HP_SUB, TURRET_HP_SUB]);
    expect(world.boss.totalHardpoints).toBe(4);
    expect(totalBossHpSub(world)).toBe(SOLO_TOTAL_HP_SUB);
    expect(divTrunc(totalBossHpSub(world), 100)).toBe(6_800);
    // Every former Salvage yield is pure Score: parts carry `scoreValue`, never `bonusScore`.
    for (const part of bossParts(world)) {
      expect('bonusScore' in part).toBe(false);
      expect(part.scoreValue).toBe(REGISTRY.bosses[BOSS_ID].parts.find((def) => def.id === part.bossPartId)!.scoreReward);
    }
  });

  it('co-op scales every part by 1.8x to 1_224_000 SubHp (12,240 HP) with identical bullet counts', () => {
    const bossDef = REGISTRY.bosses[BOSS_ID];
    expect(bossDef.coopHpScaleBps).toBe(COOP_BOSS_HP_SCALE_BPS);

    const coop = spawnBossWorld('coop');
    expect(coreSlot(coop).maxHpSub).toBe(756_000);
    expect(coop.boss.coreMaxHpSub).toBe(756_000);
    expect(turretSlots(coop).map((t) => t.maxHpSub)).toEqual([117_000, 117_000, 117_000, 117_000]);
    expect(totalBossHpSub(coop)).toBe(1_224_000);
    expect(divTrunc(totalBossHpSub(coop), 100)).toBe(12_240);

    const profile = (world: WorldState): number[] => {
      const out: number[] = [];
      for (let i = 0; i < 400; i++) {
        const before = world.nextUid;
        stepBossAI(world, REGISTRY);
        out.push(world.nextUid - before);
      }
      return out;
    };
    const soloProfile = profile(spawnBossWorld('solo'));
    const coopProfile = profile(spawnBossWorld('coop'));
    expect(soloProfile.some((n) => n > 0)).toBe(true);
    expect(coopProfile).toEqual(soloProfile);
  });
});

/* ------------------------------------------------------------------ */
/* Pre-damage armor snapshot & 75% SubHp core armor                    */
/* ------------------------------------------------------------------ */

describe('tick-start core armor', () => {
  it('while any turret lives at tick start the core takes exactly 25% SubHp damage', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    snapshotBossArmorAtTickStart(world);
    expect(world.boss.aliveHardpointsAtTickStart).toBe(4);

    shootCore(world, 1_000);
    damagePass(world);
    expect(core.hpSub).toBe(CORE_HP_SUB - 250);
    expect(250).toBe(divTrunc(1_000 * BOSS_CORE_ARMOR_MULT_BPS, 10_000));
  });

  it('armored core damage has no max(1) floor — a 1 SubHp hit deals 0', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    snapshotBossArmorAtTickStart(world);
    shootCore(world, 1);
    damagePass(world);
    expect(core.hpSub).toBe(CORE_HP_SUB);
  });

  it('the armored core stops innate pierce cold', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    const dummyIndex = allocEnemy(world);
    const dummy = at(world.pools.enemies, dummyIndex);
    dummy.x = core.x + 256;
    dummy.y = core.y;
    dummy.hpSub = 1_000_000;
    dummy.maxHpSub = 1_000_000;
    dummy.radiusFx = 256;

    snapshotBossArmorAtTickStart(world);
    const shot = shootCore(world, 1_000, 2);
    damagePass(world);
    expect(core.hpSub).toBe(CORE_HP_SUB - 250);
    expect(shot.active).toBe(false);
    expect(dummy.hpSub).toBe(1_000_000);
  });

  it('once all four turrets are destroyed the core takes 100% damage and boss parts still stop pierce', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    for (const t of turretSlots(world)) t.hpSub = 0;
    damagePass(world);
    expect(world.boss.destroyedHardpoints).toBe(4);
    expect(world.economy.score).toBe(4 * COLOSSUS_TURRET_SCORE);

    snapshotBossArmorAtTickStart(world);
    expect(world.boss.aliveHardpointsAtTickStart).toBe(0);

    const dummyIndex = allocEnemy(world);
    const dummy = at(world.pools.enemies, dummyIndex);
    dummy.x = core.x + 256;
    dummy.y = core.y;
    dummy.hpSub = 1_000_000;
    dummy.maxHpSub = 1_000_000;
    dummy.radiusFx = 256;

    const shot = shootCore(world, 1_000, 2);
    damagePass(world);
    expect(core.hpSub).toBe(CORE_HP_SUB - 1_000);
    // Boss parts always stop pierce so innate pierce cannot double-hit stacked boss turrets.
    expect(shot.active).toBe(false);
    expect(dummy.hpSub).toBe(1_000_000);
  });

  it('innate pierce stops on front boss turrets without double-hitting stacked rear turrets', () => {
    const world = spawnBossWorld('solo');
    const turrets = turretSlots(world);
    const frontLeft = turrets.find((t) => t.bossPartId === 'boss_s1_colossus_turret_fl')!;
    const rearLeft = turrets.find((t) => t.bossPartId === 'boss_s1_colossus_turret_rl')!;
    const idx = allocPlayerShot(world);
    const s = at(world.pools.playerShots, idx);
    s.pilot = 0;
    s.weaponId = 'wpn_beam';
    s.weaponLevel = 4;
    s.x = frontLeft.x;
    s.y = rearLeft.y;
    s.prevX = frontLeft.x;
    s.prevY = frontLeft.y + 2_048;
    s.originX = frontLeft.x;
    s.originY = frontLeft.y + 4_096;
    s.radiusFx = 1_024;
    s.damageSub = 1_400;
    s.pierceRemaining = 2;
    s.maxAgeTicks = 30;
    s.rangeFx = 92_160;
    s.spawnedTick = world.tick - 1;
    snapshotBossArmorAtTickStart(world);
    damagePass(world);
    expect(frontLeft.hpSub).toBe(TURRET_HP_SUB - 1_400);
    expect(rearLeft.hpSub).toBe(TURRET_HP_SUB);
    expect(s.active).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Hardpoints-first smart-bomb budget                                  */
/* ------------------------------------------------------------------ */

describe('hardpoints-first bomb budget', () => {
  it('spends the budget on turrets in declaration order before the core and never exceeds 23_800 (3.5% cap)', () => {
    const world = spawnBossWorld('solo');
    expect(world.boss.bombDamageCapSub).toBe(COLOSSUS_BOMB_CAP_SUB);
    snapshotBossArmorAtTickStart(world);
    detonateBomb(world);

    const turrets = turretSlots(world);
    expect(turrets[0]?.hpSub).toBe(TURRET_HP_SUB - COLOSSUS_BOMB_CAP_SUB);
    expect(turrets[1]?.hpSub).toBe(TURRET_HP_SUB);
    expect(turrets[2]?.hpSub).toBe(TURRET_HP_SUB);
    expect(turrets[3]?.hpSub).toBe(TURRET_HP_SUB);
    expect(coreSlot(world).hpSub).toBe(CORE_HP_SUB);
    expect(totalBossDamageSub(world)).toBe(COLOSSUS_BOMB_CAP_SUB);
  });

  it('routes the remainder to the core obeying the tick-start armor', () => {
    const world = spawnBossWorld('solo');
    for (const t of turretSlots(world)) t.hpSub = 5_000;
    snapshotBossArmorAtTickStart(world);
    const before = bossParts(world).map((e) => e.hpSub);
    detonateBomb(world);
    const after = bossParts(world).map((e) => e.hpSub);
    let dealt = 0;
    for (let i = 0; i < before.length; i++) dealt += at(before, i) - at(after, i);

    // 4 x 5_000 to the turrets, then 25% of the 3_800 remainder (950) into the armored core.
    expect(dealt).toBe(20_950);
    expect(dealt).toBeLessThanOrEqual(COLOSSUS_BOMB_CAP_SUB);
    expect(coreSlot(world).hpSub).toBe(CORE_HP_SUB - 950);
  });
});

/* ------------------------------------------------------------------ */
/* Boss kill beats the 5_400-tick timeout                               */
/* ------------------------------------------------------------------ */

describe('boss kill precedence', () => {
  it('killing the core on tick 5_400 defeats the boss, cancels an active deathbomb and banks pure Score (no blueprint)', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    boss.entryRemainingTicks = 0;
    boss.elapsedTicks = SECTOR1_BOSS_TIMEOUT_TICKS;
    coreSlot(world).hpSub = 0;

    const p = p1(world);
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = 2;
    p.capacitorGauge = 10_000;
    for (let i = 0; i < 3; i++) spawnBullet(world, i * 1_000, 1_000);

    settleBossOutcome(world, REGISTRY);

    expect(boss.defeated).toBe(true);
    expect(boss.timedOut).toBe(false);
    expect(boss.active).toBe(false);
    expect(boss.fullDismantled).toBe(false);
    expect(p.status).toBe('Alive');
    expect(p.deathbombWindowTicks).toBe(0);
    expect(p.iFrames).toBeGreaterThanOrEqual(RESPAWN_IFRAMES_TICKS);
    expect(world.economy.score).toBe(COLOSSUS_CORE_SCORE);
    expect(world.economy.fullDismantles).toBe(0);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([BOSS_ID]);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual([BOSS_ID]);
    expect(world.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect(activeBullets(world)).toBe(0);
    expect(p.capacitorGauge).toBe(10_000);
    expect(eventTypes(world)).toContain('boss_defeated');
    expect(world.events.events.slice(0, world.events.count).find((e) => e.type === 'boss_defeated')?.kind).toBe('');
    expectPureScoreEconomy(world);
  });

  it('Boss Practice banks nothing for the profile: no reached / cleared ids, no dismantle credit', () => {
    const world = spawnBossWorld('solo', { runKind: 'boss_practice' });
    expect(world.rules.rewardsEnabled).toBe(false);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual([]);
    for (const t of turretSlots(world)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;
    world.boss.entryRemainingTicks = 0;
    damagePass(world);
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.fullDismantles).toBe(0);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([]);
    // Hardpoint and core arcade Score still lands; only the profile credit and the dismantle bonus are reward-gated.
    expect(world.economy.score).toBe(4 * COLOSSUS_TURRET_SCORE + COLOSSUS_CORE_SCORE);
  });
});

/* ------------------------------------------------------------------ */
/* Full Dismantle (same-tick final turret + core kill)                 */
/* ------------------------------------------------------------------ */

describe('full dismantle', () => {
  /** Kills every turret (settled as hardpoints) and the core on the same tick, then settles the boss. */
  function fullDismantle(opts: WorldOpts, pre: (world: WorldState) => void = () => {}): WorldState {
    const world = spawnBossWorld(opts.mode ?? 'solo', opts);
    world.boss.entryRemainingTicks = 0;
    for (const t of turretSlots(world)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;
    pre(world);
    damagePass(world);
    expect(world.boss.destroyedHardpoints).toBe(4);
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.boss.defeated).toBe(true);
    return world;
  }

  it('pays hardpoints + core + dismantle bonus in pure Score, grants +1 Module reroll and zero Salvage / Blueprint / Fragment rewards', () => {
    const world = fullDismantle({});
    expect(world.economy.score).toBe(4 * COLOSSUS_TURRET_SCORE + COLOSSUS_CORE_SCORE + COLOSSUS_DISMANTLE_BONUS);
    expect(world.economy.score).toBe(10_216);
    expect(world.economy.fullDismantles).toBe(1);
    expect(p1(world).moduleRerollsRemaining).toBe(2);
    expect(MAX_MODULE_REROLLS).toBe(3);
    expect(world.events.events.slice(0, world.events.count).find((e) => e.type === 'boss_defeated')?.kind).toBe('full_dismantle');
    expectPureScoreEconomy(world);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([BOSS_ID]);
  });

  it('the Module reroll is team credit capped at 3: eligible pilots gain +1, a capped pilot stays at 3, a SittingOut pilot gains nothing', () => {
    const world = makeWorld({ mode: 'coop' });
    const p2 = world.players[1];
    p2.status = 'SittingOut';
    p2.lives = 0;
    p1(world).moduleRerollsRemaining = 3;
    spawnBoss(world, BOSS_ID, REGISTRY);
    for (const t of turretSlots(world)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;
    world.boss.entryRemainingTicks = 0;
    damagePass(world);
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.fullDismantled).toBe(true);
    expect(p1(world).moduleRerollsRemaining).toBe(3);
    expect(p2.moduleRerollsRemaining).toBe(1);
    expect(p2.status).toBe('SittingOut');

    // A DownedBeacon pilot is still in the sortie and receives the team credit.
    const downed = makeWorld({ mode: 'coop' });
    const q2 = downed.players[1];
    q2.status = 'DownedBeacon';
    q2.beacon.active = true;
    spawnBoss(downed, BOSS_ID, REGISTRY);
    for (const t of turretSlots(downed)) t.hpSub = 0;
    coreSlot(downed).hpSub = 0;
    downed.boss.entryRemainingTicks = 0;
    damagePass(downed);
    settleBossOutcome(downed, REGISTRY);
    expect(downed.boss.fullDismantled).toBe(true);
    expect(q2.moduleRerollsRemaining).toBe(2);
  });

  it('Arcade Pure launches with 0 Module rerolls and a Full Dismantle grants none', () => {
    const world = fullDismantle({ arcadePure: true });
    expect(p1(world).moduleRerollsRemaining).toBe(0);
    expect(world.rules.arcadePure).toBe(true);
    expect(world.economy.fullDismantles).toBe(1);
    expect(world.economy.score).toBe(10_216);
  });

  it('no Refit v2 Module adds hardpoint Score (Ace Telemetry retired): a full kit dismantle scores like a plain one', () => {
    const plain = fullDismantle({});
    const kitted = fullDismantle({ modules: ['sys_tac_gold_rush', 'sys_tac_point_defense', 'sys_focus_knife_edge'] });
    expect(kitted.economy.score).toBe(plain.economy.score);
  });

  it('a partial dismantle (one turret left standing) pays no bonus, no reroll and flags no full dismantle', () => {
    const world = spawnBossWorld('solo');
    world.boss.entryRemainingTicks = 0;
    const turrets = turretSlots(world);
    for (const t of turrets.slice(1)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;
    damagePass(world);
    expect(world.boss.destroyedHardpoints).toBe(3);
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.fullDismantled).toBe(false);
    expect(world.boss.defeated).toBe(true);
    expect(world.economy.score).toBe(3 * COLOSSUS_TURRET_SCORE + COLOSSUS_CORE_SCORE);
    expect(world.economy.fullDismantles).toBe(0);
    expect(p1(world).moduleRerollsRemaining).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* Timeout (5_400 t with the core still standing)                      */
/* ------------------------------------------------------------------ */

describe('boss timeout', () => {
  it('pays the timeout Score, forfeits the dismantle and the clear, clears bullets with 0 credit and starts 180 t grace', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    boss.entryRemainingTicks = 0;
    boss.elapsedTicks = SECTOR1_BOSS_TIMEOUT_TICKS - 1;

    const p = p1(world);
    p.capacitorGauge = 10_000;
    for (let i = 0; i < 4; i++) spawnBullet(world, i * 1_000, 1_000);

    settleBossOutcome(world, REGISTRY);

    expect(boss.coreHpSub).toBe(CORE_HP_SUB);
    expect(boss.timedOut).toBe(true);
    expect(boss.defeated).toBe(false);
    expect(boss.active).toBe(false);
    expect(boss.fullDismantled).toBe(false);
    expect(world.economy.score).toBe(COLOSSUS_TIMEOUT_SCORE);
    expect(world.economy.fullDismantles).toBe(0);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([]);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual([BOSS_ID]);
    expect(p.moduleRerollsRemaining).toBe(1);
    expect(activeBullets(world)).toBe(0);
    expect(p.capacitorGauge).toBe(10_000);
    expect(world.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect(bossParts(world)).toHaveLength(0);
    expect(world.events.events.slice(0, world.events.count).some((e) => e.type === 'boss_defeated')).toBe(false);
    expect(world.events.events.slice(0, world.events.count).some((e) => e.type === 'sector_cleared')).toBe(true);
    expectPureScoreEconomy(world);
  });
});

describe('boss timeout — pilots frozen in the deathbomb window', () => {
  function timeOut(guardUses: number): WorldState {
    const world = spawnBossWorld('coop');
    world.boss.entryRemainingTicks = 0;
    world.boss.elapsedTicks = SECTOR1_BOSS_TIMEOUT_TICKS - 1;
    const p = p1(world);
    p.status = 'PendingDeathbomb';
    p.deathbombWindowTicks = 2;
    p.iFrames = 0;
    p.trophyGuardUses = guardUses;
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.timedOut).toBe(true);
    expect([p.status, p.deathbombWindowTicks, p.iFrames, p.trophyGuardUses]).toEqual(['Alive', 0, RESPAWN_IFRAMES_TICKS, 0]);
    return world;
  }

  it('returns the pilot to Alive and voids the no-hit clear after the fatal hit', () => {
    const world = timeOut(0);
    expect(eventTypes(world)).not.toContain('shield_shatter');
    expect(world.timeline.sectorNoHitValid).toBe(false);
  });

  it('spends an available Sovereign guard on the hit, which voids the no-hit clear', () => {
    const world = timeOut(1);
    expect(world.events.events.slice(0, world.events.count).filter((e) => e.type === 'shield_shatter').map((e) => e.kind)).toEqual(['sovereign_guard']);
    expect(world.timeline.sectorNoHitValid).toBe(false);
  });

  it('arms Sovereign guard charges only for pilots still in the fight', () => {
    for (const status of ['SittingOut', 'Eliminated'] as const) {
      const world = makeWorld({ mode: 'coop' });
      for (const p of world.players) p.upgradeMask |= 1 << REGISTRY.trophyBoons.trophy_sovereign.bit;
      at(world.players, 1).status = status;
      spawnBoss(world, BOSS_ID, REGISTRY);
      expect(world.players.map((p) => p.trophyGuardUses)).toEqual([1, 0]);
    }
  });
});

describe('S3 runaway rail car', () => {
  it.each([4_096, 16_384, 27_000])('a coupler break %i Fx into the return leg launches the car from where it is, down the rail that is left', (intoReturn) => {
    const world = createWorldFromV07Init(createV07WorldInit({
      seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REGISTRY, weapons: ['wpn_spread', null],
      runKind: 'boss_practice', rules: { practicePhase: 2 },
    }), REGISTRY);
    spawnBoss(world, 'boss_s3_rail_fortress', REGISTRY);
    while (world.boss.entryRemainingTicks > 0) stepWorld(world, 0, 0, REGISTRY);
    const slot = (id: string) => bossParts(world).find((e) => e.bossPartId === `boss_s3_rail_fortress_turret_${id}`);
    const pose = REGISTRY.bosses.boss_s3_rail_fortress.parts.find((p) => p.id === 'boss_s3_rail_fortress_turret_rl')!.pose!;
    const points = pose.points!;
    let total = 0;
    for (let i = 1; i < points.length; i++) total += fxHypot(at(points, i).xFx - at(points, i - 1).xFx, at(points, i).yFx - at(points, i - 1).yFx);
    expect(total).toBeGreaterThan(27_000);
    const car = slot('rl')!;
    p1(world).iFrames = 1_000;
    car.trackS = total + intoReturn;
    stepWorld(world, 0, 0, REGISTRY);
    const [x, y] = [car.x, car.y];
    slot('fr')!.hpSub = 0;
    stepWorld(world, 0, 0, REGISTRY);
    while (world.hitStopTicks > 0) stepWorld(world, 0, 0, REGISTRY);
    if (!car.trackRunaway) stepWorld(world, 0, 0, REGISTRY);
    expect([car.active, car.trackRunaway, world.boss.escaped]).toEqual([true, true, false]);
    // One coupled step, one runaway step and the hull's own drift: never a teleport.
    expect(fxHypot(car.x - x, car.y - y)).toBeLessThan(2_048);
    let ticks = 0;
    while (car.active && car.trackRunaway && ticks < 600) {
      p1(world).iFrames = 1_000;
      stepWorld(world, 0, 0, REGISTRY);
      ticks += 1;
    }
    // At 320 Fx per tick the remaining rail is `intoReturn` long.
    expect(Math.abs(ticks - intoReturn / 320)).toBeLessThanOrEqual(4);
    expect(world.boss.escaped).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Anti-Camp Thermal Flak                                              */
/* ------------------------------------------------------------------ */

describe('anti-camp thermal flak', () => {
  it('camping within 32 px escalates warning to burning and spawns 6 non-grazeable radial orbs', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const hazardDef = REGISTRY.bosses[BOSS_ID].pointBlankHazard;
    expect(hazardDef).not.toBeNull();
    if (hazardDef === null) throw new Error('expected S1 Colossus pointBlankHazard');
    expect(hazardDef.triggerRadiusFx).toBe(32 * FX_SCALE);
    expect(hazardDef.orbCount).toBe(6);

    boss.entryRemainingTicks = 0;
    stepBossAI(world, REGISTRY);
    expect(boss.hazardState).toBe('idle');

    const p = p1(world);
    p.x = boss.x;
    p.y = boss.y + 4_000;
    p.iFrames = 0;

    stepBossAI(world, REGISTRY);
    expect(boss.hazardState).toBe('warning');
    expect(boss.hazardDwellTicks).toBe(1);

    for (let i = 0; i < hazardDef.warningTicks; i++) stepBossAI(world, REGISTRY);
    expect(boss.hazardState).toBe('burning');

    const orbs = world.pools.enemyBullets.filter((b) => b.active);
    expect(orbs).toHaveLength(6);
    for (const orb of orbs) {
      expect(orb.grazeEligible).toBe(false);
      expect(orb.isBoss).toBe(true);
    }
    expect(new Set(orbs.map((o) => o.angleAng)).size).toBe(6);

    const aura = world.pools.hazards.find((h) => h.active && h.kind === 'thermal_aura');
    expect(aura?.radiusFx).toBe(hazardDef.burnRadiusFx);

    p.shieldCharges = 1;
    p.iFrames = 0;
    p.capacitorGauge = 0;
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(0);
    expect(p.capacitorGauge).toBe(0);

    const contrast = spawnBullet(world, p.x + 2_048, p.y);
    stepGrazeRing(world, REGISTRY);
    expect(contrast.active).toBe(true);
    expect(p.stats.grazes).toBe(1);
    expect(p.capacitorGauge).toBe(0); // full shield: the graze overflows into bomb fragments
    expect(p.bombFragmentGauge).toBe(scaleBps(3_000, 2_500) + 1_500);
  });

  it('the flak origin tracks the patrolling boss and the aura dies on the exact tick burning ends', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const hazardDef = REGISTRY.bosses[BOSS_ID].pointBlankHazard;
    expect(hazardDef).not.toBeNull();
    if (hazardDef === null) throw new Error('expected S1 Colossus pointBlankHazard');
    boss.entryRemainingTicks = 0;
    // The patrol clock (`elapsedTicks`) only advances in Step 9, as in the real pipeline.
    const tickBoss = (): void => {
      stepBossAI(world, REGISTRY);
      settleBossOutcome(world, REGISTRY);
    };
    tickBoss();

    const p = p1(world);
    p.x = boss.x;
    p.y = boss.y + 4_000;
    p.iFrames = 0;
    tickBoss();
    expect(boss.hazardState).toBe('warning');
    const originAtWarning = boss.hazardOriginX;
    let patrolDrifted = false;
    for (let i = 1; i < hazardDef.warningTicks; i++) {
      tickBoss();
      expect(boss.hazardState).toBe('warning');
      expect(boss.hazardOriginX).toBe(boss.x);
      expect(boss.hazardOriginY).toBe(boss.y);
      patrolDrifted = patrolDrifted || boss.hazardOriginX !== originAtWarning;
    }
    expect(patrolDrifted).toBe(true);

    tickBoss();
    expect(boss.hazardState).toBe('burning');
    expect(boss.hazardOriginX).toBe(boss.x);
    expect(boss.hazardOriginY).toBe(boss.y);
    const aura = (): HazardSlot | undefined => world.pools.hazards.find((h) => h.active && h.kind === 'thermal_aura');
    expect(aura()?.remainingTicks).toBe(2);
    expect(aura()?.x).toBe(boss.x);

    for (let i = 1; i < hazardDef.burnTicks; i++) {
      tickBoss();
      expect(boss.hazardState).toBe('burning');
      expect(boss.hazardOriginX).toBe(boss.x);
      expect(boss.hazardOriginY).toBe(boss.y);
      expect(aura()?.x).toBe(boss.x);
      expect(aura()?.y).toBe(boss.y);
    }
    expect(aura()).toBeDefined();

    // Last burning tick: the state flips to cooldown and the aura is gone immediately.
    tickBoss();
    expect(boss.hazardState).toBe('cooldown');
    expect(aura()).toBeUndefined();
    expect(boss.hazardOriginX).toBe(boss.x);
  });
});

/* ------------------------------------------------------------------ */
/* Phase adds: staggered entry, 0 payout past the cap                  */
/* ------------------------------------------------------------------ */

describe('boss phase adds', () => {
  function bossAdds(world: WorldState): EnemySlot[] {
    return world.pools.enemies.filter((e) => e.active && e.isBossAdd);
  }

  /** Core at 50%: the next AI tick adopts phase 1 (2 corvettes @ 90 t, then 2 drones @ 300 t). */
  function phaseOneWorld(): WorldState {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    core.hpSub = divTrunc(core.maxHpSub, 2);
    world.boss.coreHpSub = core.hpSub;
    world.boss.entryRemainingTicks = 0;
    return world;
  }

  it('adds enter one per spacingTicks instead of all at once, and actually fly onto the playfield', () => {
    const world = phaseOneWorld();
    const boss = world.boss;
    const corvette = REGISTRY.enemies.enemy_missile_corvette;
    stepBossAI(world, REGISTRY);
    expect(boss.phaseIndex).toBe(1);
    // Both atTick=0 Phase-2 entries spawn on phase entry: first corvette + left-flank recovery red blimp.
    expect(bossAdds(world)).toHaveLength(2);
    const first = bossAdds(world).find((e) => e.enemyId === 'enemy_missile_corvette')!;
    expect(first).toBeDefined();
    // v0.8 R2 (P2-1): phase adds slide in from off-screen with lead-in before reaching their authored spawnY (-4_096).
    expect(first.spawnY).toBe(-4_096);
    expect(first.leadInTicks).toBeGreaterThan(0);
    expect(first.y).toBeLessThan(first.spawnY);
    expect(first.vy).toBe(corvette.moveSpeedFx);
    expect(first.scoreValue).toBe(corvette.bonusScore);
    expect(first.capacitorValue).toBe(corvette.capacitorValue);
    const blimps = bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp');
    expect(blimps).toHaveLength(1);
    expect(blimps[0]!.guaranteedDrop).toBe('power');
    expect(blimps[0]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 2_200));
    // The 43 px carrier and 41 px escort share their hover row. Leave a visible gap.
    expect(first.x - blimps[0]!.x).toBeGreaterThanOrEqual(48 * 256);

    // Phase 2's staggered drone pair (atTick=320, count=2, spacingTicks=24) enters one per spacingTicks.
    // The phase-entry tick already ticked the 320 countdown down to 319, so 318 more ticks leaves 1 tick remaining.
    for (let i = 0; i < 318; i++) stepBossAI(world, REGISTRY);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_boss_drone')).toHaveLength(0);
    stepBossAI(world, REGISTRY);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_boss_drone')).toHaveLength(1);
    expect(boss.phaseAddsPaid).toBe(false);
    const drone1 = bossAdds(world).find((e) => e.enemyId === 'enemy_boss_drone')!;
    for (let i = 0; i < 23; i++) stepBossAI(world, REGISTRY);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_boss_drone')).toHaveLength(1);
    stepBossAI(world, REGISTRY);
    const drones = bossAdds(world).filter((e) => e.enemyId === 'enemy_boss_drone');
    expect(drones).toHaveLength(2);
    const second = drones.find((e) => e !== drone1)!;
    expect(second.x).toBe(scaleBps(PLAYFIELD_W_FX, 7_000));
    expect(boss.spawnCursor).toBe(4);
    expect(boss.phaseAddsPaid).toBe(true);

    const ctx = getLiveOverhaulContext(world, REGISTRY);
    const slideTicks = Math.max(first.leadInTicks, second.leadInTicks) + 20;
    for (let i = 0; i < slideTicks; i++) stepMotionAndEnemyAI(world, REGISTRY, ctx);
    expect(first.y).toBeGreaterThan(0);
    expect(second.y).toBeGreaterThan(0);
  });

  it('jumping directly from Phase 1 past Phase 2 into Phase 3 still spawns the Phase-2 recovery Red Blimp on the left flank', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const core = coreSlot(world);
    boss.entryRemainingTicks = 0;
    // Tick once in Phase 1 (phaseIndex = 0) to initialize phase 0 timers.
    stepBossAI(world, REGISTRY);
    expect(boss.phaseIndex).toBe(0);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp')).toHaveLength(0);

    // Simulate a massive bomb burst jumping core HP from 100% straight to 20% (Phase 3, skipping Phase 2).
    core.hpSub = scaleBps(core.maxHpSub, 2_000);
    boss.coreHpSub = core.hpSub;
    stepBossAI(world, REGISTRY);

    expect(boss.phaseIndex).toBe(2);
    const blimps = bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp');
    expect(blimps).toHaveLength(1);
    expect(blimps[0]!.guaranteedDrop).toBe('power');
    expect(blimps[0]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 2_200));
    // Tuned S1 Colossus Phase 3 keeps the arena clean of heavy gunships so the lunge stays readable.
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_heavy_gunship')).toHaveLength(0);
  });

  it('adds past the per-phase salvage cap and co-op escorts pay 0 salvage-Score and 0 Capacitor', () => {
    const bossDef = REGISTRY.bosses[BOSS_ID];
    const droneDef = REGISTRY.enemies.enemy_boss_drone;
    const world = phaseOneWorld();
    const boss = world.boss;
    stepBossAI(world, REGISTRY);
    expect(bossAdds(world)).toHaveLength(2);
    boss.spawnCursor = bossDef.phaseAddScoreCap;
    // Index 2 of phase 1 spawnEvents is the staggered boss-drone pair (timers occupy 2 slots per event).
    const droneTimer = bossDef.phases[1]!.coreAttacks.length + 2 * 2;
    boss.attackTimers[droneTimer] = 0;
    stepBossAI(world, REGISTRY);
    const capped = bossAdds(world).find((e) => e.enemyId === 'enemy_boss_drone')!;
    expect(capped.scoreValue).toBe(0); // 0 salvage-Score past the per-phase cap (arcade base score stays)
    expect(capped.score).toBe(droneDef.score);
    expect(capped.capacitorValue).toBe(0);
    expect(boss.spawnCursor).toBe(bossDef.phaseAddScoreCap + 1);

    // Phase 0's flank escorts are coop-only: unpaid, staggered, and never advance the cursor.
    const coop = spawnBossWorld('coop');
    const coopBoss = coop.boss;
    coopBoss.entryRemainingTicks = 0;
    stepBossAI(coop, REGISTRY);
    expect(coopBoss.phaseIndex).toBe(0);
    expect(bossAdds(coop)).toHaveLength(0);
    coopBoss.attackTimers[bossDef.phases[0]!.coreAttacks.length] = 0;
    stepBossAI(coop, REGISTRY);
    expect(bossAdds(coop)).toHaveLength(1);
    const escort = bossAdds(coop)[0]!;
    expect(escort.coopOnly).toBe(true);
    expect(escort.scoreValue).toBe(0);
    expect(escort.score).toBe(REGISTRY.enemies.enemy_flank_interceptor.score);
    expect(escort.capacitorValue).toBe(0);
    expect(coopBoss.spawnCursor).toBe(0);
    for (let i = 0; i < 39; i++) stepBossAI(coop, REGISTRY);
    expect(bossAdds(coop)).toHaveLength(1);
    stepBossAI(coop, REGISTRY);
    expect(bossAdds(coop)).toHaveLength(2);
    expect(coopBoss.spawnCursor).toBe(0);
  });
});

describe('boss kill — a pilot frozen in the deathbomb window', () => {
  it('is saved by the kill, but the lethal hit still voids the no-hit clear', () => {
    for (const hit of [true, false]) {
      const world = spawnBossWorld('solo');
      world.boss.entryRemainingTicks = 0;
      const p = p1(world);
      if (hit) {
        p.status = 'PendingDeathbomb';
        p.deathbombWindowTicks = 2;
      }
      coreSlot(world).hpSub = 0;
      settleBossOutcome(world, REGISTRY);
      expect(world.boss.defeated).toBe(true);
      expect(p.status).toBe('Alive');
      expect(world.timeline.sectorNoHitValid, `hit=${hit}`).toBe(!hit);
    }
  });
});
