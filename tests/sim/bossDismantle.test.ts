/**
 * Boss & Dismantle Gate — multi-part boss HP reconciliation (solo / co-op), the
 * tick-start 75% SubHp core armor snapshot, the hardpoints-first 60_000 SubHp bomb
 * budget, boss-kill precedence over the 5_400-tick timeout, full-dismantle payouts
 * and the anti-camp thermal flak orbs.
 */
import { describe, expect, it } from 'vitest';
import type { RunMode } from '@content/saveTypes';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { EvolutionId, ResolvedPilotLoadout } from '@content/types';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from './helpers/testRegistry';
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  BOSS_RESERVED_SLOTS,
  BOMB_BOSS_DAMAGE_CAP_SUB,
  BOMB_EMP_MAX_BULLETS,
  COOP_BOSS_HP_SCALE_BPS,
  FX_SCALE,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
  SECTOR1_BOSS_TIMEOUT_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
} from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocEnemyBullet, allocPlayerShot, type EnemyBulletSlot, type EnemySlot, type HazardSlot, type PlayerShotSlot } from '@sim/state/pools';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { INPUT_BIT, createWorldState, type PlayerState, type WorldState } from '@sim/state/world';
import { snapshotBossArmorAtTickStart, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import {
  stepBombsAndDeathbombs,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { bankCurrentSectorRewards } from '@sim/systems/economy';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const BOSS_ID = 'boss_s1_colossus' as const;
const CORE_HP_SUB = 420_000;
const TURRET_HP_SUB = 65_000;
const SOLO_TOTAL_HP_SUB = CORE_HP_SUB + 4 * TURRET_HP_SUB;
const COLOSSUS_BOMB_CAP_SUB = 30_600;
const COLOSSUS_TURRET_SALVAGE = 4;
const COLOSSUS_CORE_SALVAGE = 185;
const COLOSSUS_TIMEOUT_SALVAGE = 92;
const COLOSSUS_DUP_BP_SALVAGE = 40;
const COLOSSUS_DISMANTLE_BONUS = 15;
const FIRST_CLEAR_BP = 'bp_mod_shield_graze_siphon' as const;

const BASE_LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_spread',
  primaryEvolutionId: null,
  secondaryWeaponId: null,
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 2,
  startingBombs: 2,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 256,
  swapRampTicks: 15,
  avionicsCooldownTicks: 0,
  bombBossDamageCapSub: BOMB_BOSS_DAMAGE_CAP_SUB,
  empBulletCap: BOMB_EMP_MAX_BULLETS,
  shatterLockoutTicks: 0,
  flags: 0,
};

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function makeWorld(mode: RunMode = 'solo'): WorldState {
  const loadout = BASE_LOADOUT;
  return createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 1,
    mode,
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [loadout, mode === 'coop' ? loadout : null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: [0, 0],
  });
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

function spawnBossWorld(mode: RunMode = 'solo'): WorldState {
  const world = makeWorld(mode);
  spawnBoss(world, BOSS_ID, CONTENT_REGISTRY);
  return world;
}

/** A stationary player shot placed right on the boss core. */
function shootCore(world: WorldState, damageSub: number, evolutionId: EvolutionId | null = null): PlayerShotSlot {
  const core = coreSlot(world);
  const index = allocPlayerShot(world);
  const s = at(world.pools.playerShots, index);
  s.pilot = 0;
  s.weaponId = 'wpn_beam';
  s.evolutionId = evolutionId;
  s.weaponLevel = 1;
  s.x = core.x;
  s.y = core.y;
  s.prevX = core.x;
  s.prevY = core.y;
  s.originX = core.x;
  s.originY = core.y;
  s.radiusFx = 256;
  s.damageSub = damageSub;
  s.pierceRemaining = evolutionId === 'evol_beam_pierce' ? 2 : 0;
  s.maxAgeTicks = 10;
  s.rangeFx = 92_160;
  return s;
}

function detonateBomb(world: WorldState): void {
  const p = p1(world);
  p.bombs = 1;
  stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], CONTENT_REGISTRY);
  stepBombsAndDeathbombs(world, [0, 0], [0, 0], CONTENT_REGISTRY);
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
  });

  it('co-op scales every part by 1.8x to 1_224_000 SubHp (12,240 HP) with identical bullet counts', () => {
    const bossDef = CONTENT_REGISTRY.bosses[BOSS_ID];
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
        stepBossAI(world, CONTENT_REGISTRY);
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
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(core.hpSub).toBe(CORE_HP_SUB - 250);
    expect(250).toBe(divTrunc(1_000 * BOSS_CORE_ARMOR_MULT_BPS, 10_000));
  });

  it('armored core damage has no max(1) floor — a 1 SubHp hit deals 0', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    snapshotBossArmorAtTickStart(world);
    shootCore(world, 1);
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(core.hpSub).toBe(CORE_HP_SUB);
  });

  it('the armored core stops evol_beam_pierce cold', () => {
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
    const shot = shootCore(world, 1_000, 'evol_beam_pierce');
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(core.hpSub).toBe(CORE_HP_SUB - 250);
    expect(shot.active).toBe(false);
    expect(dummy.hpSub).toBe(1_000_000);
  });

  it('once all four turrets are destroyed the core takes 100% damage and boss parts still stop pierce', () => {
    const world = spawnBossWorld('solo');
    const core = coreSlot(world);
    for (const t of turretSlots(world)) t.hpSub = 0;
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(world.boss.destroyedHardpoints).toBe(4);

    snapshotBossArmorAtTickStart(world);
    expect(world.boss.aliveHardpointsAtTickStart).toBe(0);

    const dummyIndex = allocEnemy(world);
    const dummy = at(world.pools.enemies, dummyIndex);
    dummy.x = core.x + 256;
    dummy.y = core.y;
    dummy.hpSub = 1_000_000;
    dummy.maxHpSub = 1_000_000;
    dummy.radiusFx = 256;

    const shot = shootCore(world, 1_000, 'evol_beam_pierce');
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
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
    snapshotBossArmorAtTickStart(world);
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(frontLeft.hpSub).toBe(TURRET_HP_SUB - 1_400);
    expect(rearLeft.hpSub).toBe(TURRET_HP_SUB);
    expect(s.active).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Hardpoints-first bomb cap (60_000 SubHp)                            */
/* ------------------------------------------------------------------ */

describe('hardpoints-first bomb budget', () => {
  it('spends the budget on turrets in declaration order before the core and never exceeds 30_600 (4.5% cap)', () => {
    const world = spawnBossWorld('solo');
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

    // 4 x 5_000 to the turrets, then 25% of the 10_600 remainder (2_650) into the armored core.
    expect(dealt).toBe(22_650);
    expect(dealt).toBeLessThanOrEqual(COLOSSUS_BOMB_CAP_SUB);
    expect(coreSlot(world).hpSub).toBe(CORE_HP_SUB - 2_650);
  });
});

/* ------------------------------------------------------------------ */
/* Boss kill beats the 5_400-tick timeout                               */
/* ------------------------------------------------------------------ */

describe('boss kill precedence', () => {
  it('killing the core on tick 5_400 defeats the boss and cancels an active deathbomb', () => {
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

    settleBossOutcome(world, CONTENT_REGISTRY, []);

    expect(boss.defeated).toBe(true);
    expect(boss.timedOut).toBe(false);
    expect(boss.active).toBe(false);
    expect(boss.fullDismantled).toBe(false);
    expect(p.status).toBe('Alive');
    expect(p.deathbombWindowTicks).toBe(0);
    expect(p.iFrames).toBeGreaterThanOrEqual(RESPAWN_IFRAMES_TICKS);
    expect(world.economy.currentSectorSalvage).toBe(COLOSSUS_CORE_SALVAGE);
    expect(world.economy.bankedRewards.newBlueprints).toContain(FIRST_CLEAR_BP);
    expect(world.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect(activeBullets(world)).toBe(0);
    expect(p.capacitorGauge).toBe(10_000);
  });

  it('a duplicate clear pays +40 Salvage instead of the first-clear blueprint', () => {
    const unlocked = spawnBossWorld('solo');
    unlocked.boss.entryRemainingTicks = 0;
    coreSlot(unlocked).hpSub = 0;
    settleBossOutcome(unlocked, CONTENT_REGISTRY, [FIRST_CLEAR_BP]);
    expect(unlocked.economy.currentSectorSalvage).toBe(COLOSSUS_CORE_SALVAGE + COLOSSUS_DUP_BP_SALVAGE);
    expect(unlocked.economy.bankedRewards.newBlueprints).not.toContain(FIRST_CLEAR_BP);

    const banked = spawnBossWorld('solo');
    banked.boss.entryRemainingTicks = 0;
    coreSlot(banked).hpSub = 0;
    banked.economy.bankedRewards.newBlueprints.push(FIRST_CLEAR_BP);
    settleBossOutcome(banked, CONTENT_REGISTRY, []);
    expect(banked.economy.currentSectorSalvage).toBe(COLOSSUS_CORE_SALVAGE + COLOSSUS_DUP_BP_SALVAGE);
    expect(banked.economy.bankedRewards.newBlueprints.filter((id) => id === FIRST_CLEAR_BP)).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* Full Dismantle (same-tick final turret + core kill)                 */
/* ------------------------------------------------------------------ */

describe('full dismantle', () => {
  it('awards +30 Salvage and +100 fragment progress on top of the core kill', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    boss.entryRemainingTicks = 0;
    for (const t of turretSlots(world)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;

    stepPlayerDamageAndKills(world, CONTENT_REGISTRY);
    expect(world.boss.destroyedHardpoints).toBe(4);
    expect(world.economy.currentSectorSalvage).toBe(4 * COLOSSUS_TURRET_SALVAGE);
    // Fragment progress stays isolated mid-sector: 4 x 25 = 100 progress, nothing banked yet.
    expect(world.economy.bankedRewards.blueprintFragments).toBe(0);
    expect(world.economy.currentSectorFragmentProgress).toBe(100);

    settleBossOutcome(world, CONTENT_REGISTRY, []);

    expect(boss.fullDismantled).toBe(true);
    expect(boss.defeated).toBe(true);
    expect(world.economy.currentSectorSalvage).toBe(
      4 * COLOSSUS_TURRET_SALVAGE + COLOSSUS_CORE_SALVAGE + COLOSSUS_DISMANTLE_BONUS,
    );
    expect(world.economy.bankedRewards.blueprintFragments).toBe(0);
    expect(world.economy.currentSectorFragmentProgress).toBe(200);

    // Banking the sector converts exactly the whole fragments; the remainder would carry over.
    bankCurrentSectorRewards(world, 0, CONTENT_REGISTRY);
    expect(world.economy.bankedRewards.blueprintFragments).toBe(2);
    expect(world.economy.currentSectorFragmentProgress).toBe(0);
    expect(world.economy.bankedRewards.salvage).toBe(
      4 * COLOSSUS_TURRET_SALVAGE + COLOSSUS_CORE_SALVAGE + COLOSSUS_DISMANTLE_BONUS,
    );
    expect(world.economy.currentSectorSalvage).toBe(0);

    const defeated = world.events.events
      .slice(0, world.events.count)
      .find((e) => e.type === 'boss_defeated');
    expect(defeated?.kind).toBe('full_dismantle');
  });
});

/* ------------------------------------------------------------------ */
/* Timeout (5_400 t with the core still standing)                      */
/* ------------------------------------------------------------------ */

describe('boss timeout', () => {
  it('halves core Salvage, forfeits the blueprint and dismantle, clears bullets with 0 credit and starts 120 t grace', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    boss.entryRemainingTicks = 0;
    boss.elapsedTicks = SECTOR1_BOSS_TIMEOUT_TICKS - 1;

    const p = p1(world);
    p.capacitorGauge = 10_000;
    for (let i = 0; i < 4; i++) spawnBullet(world, i * 1_000, 1_000);

    settleBossOutcome(world, CONTENT_REGISTRY, []);

    expect(boss.coreHpSub).toBe(CORE_HP_SUB);
    expect(boss.timedOut).toBe(true);
    expect(boss.defeated).toBe(false);
    expect(boss.active).toBe(false);
    expect(boss.fullDismantled).toBe(false);
    expect(world.economy.currentSectorSalvage).toBe(COLOSSUS_TIMEOUT_SALVAGE);
    expect(world.economy.bankedRewards.newBlueprints).not.toContain(FIRST_CLEAR_BP);
    expect(activeBullets(world)).toBe(0);
    expect(p.capacitorGauge).toBe(10_000);
    expect(world.timeline.sectorClearGraceTicks).toBe(SECTOR_CLEAR_GRACE_TICKS);
    expect(world.timeline.sectorClearInvuln).toBe(true);
    expect(bossParts(world)).toHaveLength(0);
    expect(world.events.events.slice(0, world.events.count).some((e) => e.type === 'boss_defeated')).toBe(false);
    expect(world.events.events.slice(0, world.events.count).some((e) => e.type === 'sector_cleared')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Anti-Camp Thermal Flak                                              */
/* ------------------------------------------------------------------ */

describe('anti-camp thermal flak', () => {
  it('camping within 38 px escalates warning to burning and spawns 8 non-grazeable radial orbs', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const hazardDef = CONTENT_REGISTRY.bosses[BOSS_ID].pointBlankHazard;
    expect(hazardDef).not.toBeNull();
    if (hazardDef === null) throw new Error('expected S1 Colossus pointBlankHazard');
    expect(hazardDef.triggerRadiusFx).toBe(38 * FX_SCALE);
    expect(hazardDef.orbCount).toBe(8);

    boss.entryRemainingTicks = 0;
    stepBossAI(world, CONTENT_REGISTRY);
    expect(boss.hazardState).toBe('idle');

    const p = p1(world);
    p.x = boss.x;
    p.y = boss.y + 4_000;
    p.iFrames = 0;

    stepBossAI(world, CONTENT_REGISTRY);
    expect(boss.hazardState).toBe('warning');
    expect(boss.hazardDwellTicks).toBe(1);

    for (let i = 0; i < hazardDef.warningTicks; i++) stepBossAI(world, CONTENT_REGISTRY);
    expect(boss.hazardState).toBe('burning');

    const orbs = world.pools.enemyBullets.filter((b) => b.active);
    expect(orbs).toHaveLength(8);
    for (const orb of orbs) {
      expect(orb.grazeEligible).toBe(false);
      expect(orb.isBoss).toBe(true);
    }
    expect(new Set(orbs.map((o) => o.angleAng)).size).toBe(8);

    const aura = world.pools.hazards.find((h) => h.active && h.kind === 'thermal_aura');
    expect(aura?.radiusFx).toBe(hazardDef.burnRadiusFx);

    p.shieldCharges = 1;
    p.iFrames = 0;
    p.capacitorGauge = 0;
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(p.stats.grazes).toBe(0);
    expect(p.capacitorGauge).toBe(0);

    const contrast = spawnBullet(world, p.x + 2_048, p.y);
    stepGrazeRing(world, CONTENT_REGISTRY);
    expect(contrast.active).toBe(true);
    expect(p.stats.grazes).toBe(1);
    expect(p.capacitorGauge).toBe(3_000);
  });

  it('the flak origin tracks the patrolling boss and the aura dies on the exact tick burning ends', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const hazardDef = CONTENT_REGISTRY.bosses[BOSS_ID].pointBlankHazard;
    expect(hazardDef).not.toBeNull();
    if (hazardDef === null) throw new Error('expected S1 Colossus pointBlankHazard');
    boss.entryRemainingTicks = 0;
    // The patrol clock (`elapsedTicks`) only advances in Step 9, as in the real pipeline.
    const tickBoss = (): void => {
      stepBossAI(world, CONTENT_REGISTRY);
      settleBossOutcome(world, CONTENT_REGISTRY, []);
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
    const corvette = CONTENT_REGISTRY.enemies.enemy_missile_corvette;
    stepBossAI(world, CONTENT_REGISTRY);
    expect(boss.phaseIndex).toBe(1);
    // Both atTick=0 Phase-2 entries spawn on phase entry: first corvette + left-flank recovery red blimp.
    expect(bossAdds(world)).toHaveLength(2);
    const first = bossAdds(world).find((e) => e.enemyId === 'enemy_missile_corvette')!;
    expect(first).toBeDefined();
    expect(first.y).toBe(-4_096);
    expect(first.vy).toBe(corvette.moveSpeedFx);
    expect(first.salvageValue).toBe(corvette.salvageValue);
    expect(first.capacitorValue).toBe(corvette.capacitorValue);
    const blimps = bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp');
    expect(blimps).toHaveLength(1);
    expect(blimps[0]!.guaranteedDrop).toBe('power');
    expect(blimps[0]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 2_200));

    // 89 more ticks: the wingman corvette is still one tick out.
    for (let i = 0; i < 89; i++) stepBossAI(world, CONTENT_REGISTRY);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_missile_corvette')).toHaveLength(1);
    stepBossAI(world, CONTENT_REGISTRY);
    const corvettes = bossAdds(world).filter((e) => e.enemyId === 'enemy_missile_corvette');
    expect(corvettes).toHaveLength(2);
    const second = corvettes.find((e) => e !== first)!;
    expect(second.x).not.toBe(first.x);
    expect(boss.spawnCursor).toBe(3);
    expect(boss.phaseAddsPaid).toBe(false);

    for (let i = 0; i < 20; i++) stepMotionAndEnemyAI(world, CONTENT_REGISTRY);
    expect(first.y).toBeGreaterThan(0);
    expect(second.y).toBeGreaterThan(0);
  });

  it('jumping directly from Phase 1 past Phase 2 into Phase 3 still spawns the Phase-2 recovery Red Blimp on the left flank', () => {
    const world = spawnBossWorld('solo');
    const boss = world.boss;
    const core = coreSlot(world);
    boss.entryRemainingTicks = 0;
    // Tick once in Phase 1 (phaseIndex = 0) to initialize phase 0 timers.
    stepBossAI(world, CONTENT_REGISTRY);
    expect(boss.phaseIndex).toBe(0);
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp')).toHaveLength(0);

    // Simulate a massive bomb burst jumping core HP from 100% straight to 20% (Phase 3, skipping Phase 2).
    core.hpSub = scaleBps(core.maxHpSub, 2_000);
    boss.coreHpSub = core.hpSub;
    stepBossAI(world, CONTENT_REGISTRY);

    expect(boss.phaseIndex).toBe(2);
    const blimps = bossAdds(world).filter((e) => e.enemyId === 'enemy_red_blimp');
    expect(blimps).toHaveLength(1);
    expect(blimps[0]!.guaranteedDrop).toBe('power');
    expect(blimps[0]!.x).toBe(scaleBps(PLAYFIELD_W_FX, 2_200));
    // Phase 3's own atTick=0 heavy gunship also spawns cleanly.
    expect(bossAdds(world).filter((e) => e.enemyId === 'enemy_heavy_gunship')).toHaveLength(1);
  });

  it('adds past the per-phase salvage cap and co-op escorts pay 0 Salvage and 0 Capacitor', () => {
    const bossDef = CONTENT_REGISTRY.bosses[BOSS_ID];
    const world = phaseOneWorld();
    const boss = world.boss;
    stepBossAI(world, CONTENT_REGISTRY);
    expect(bossAdds(world)).toHaveLength(2);
    const firstCorvette = bossAdds(world).find((e) => e.enemyId === 'enemy_missile_corvette')!;
    boss.spawnCursor = bossDef.phaseAddSalvageCap;
    const eventTimer = bossDef.phases[1]!.coreAttacks.length;
    boss.attackTimers[eventTimer] = 0; // the event fires again this tick with one corvette left
    stepBossAI(world, CONTENT_REGISTRY);
    const capped = bossAdds(world).find((e) => e.enemyId === 'enemy_missile_corvette' && e !== firstCorvette)!;
    expect(capped.salvageValue).toBe(0);
    expect(capped.capacitorValue).toBe(0);
    expect(boss.spawnCursor).toBe(bossDef.phaseAddSalvageCap + 1);

    // Phase 0's flank escorts are coop-only: unpaid, staggered, and never advance the cursor.
    const coop = spawnBossWorld('coop');
    const coopBoss = coop.boss;
    coopBoss.entryRemainingTicks = 0;
    stepBossAI(coop, CONTENT_REGISTRY);
    expect(coopBoss.phaseIndex).toBe(0);
    expect(bossAdds(coop)).toHaveLength(0);
    coopBoss.attackTimers[bossDef.phases[0]!.coreAttacks.length] = 0;
    stepBossAI(coop, CONTENT_REGISTRY);
    expect(bossAdds(coop)).toHaveLength(1);
    const escort = bossAdds(coop)[0]!;
    expect(escort.coopOnly).toBe(true);
    expect(escort.salvageValue).toBe(0);
    expect(escort.capacitorValue).toBe(0);
    expect(coopBoss.spawnCursor).toBe(0);
    for (let i = 0; i < 39; i++) stepBossAI(coop, CONTENT_REGISTRY);
    expect(bossAdds(coop)).toHaveLength(1);
    stepBossAI(coop, CONTENT_REGISTRY);
    expect(bossAdds(coop)).toHaveLength(2);
    expect(coopBoss.spawnCursor).toBe(0);
  });
});
