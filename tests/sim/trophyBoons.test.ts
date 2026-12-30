/**
 * Core V2 (D-083) — Boss Trophy Boons (`PlayerState.upgradeMask` bits 9..14): the Full Dismantle grant, every one
 * of the six canonical boons at its base and Synergy Overclock magnitude, the Zero-DPS proof and the co-op /
 * persistence independence. Every fixture lives in a quiet Sector 1 (one Classic S2 launch for the Classic-boss
 * case); the shipped content stays untouched.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  BGM_BOSS_SECTOR,
  type BossId,
  type CampaignSectorId,
  type ContentRegistry,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { TROPHY_BOONS, TROPHY_BOON_ORDER, trophyBoonForBoss, type TrophyBoonId } from '@content/trophyBoons';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { V07_SIM_SCHEMA_VERSION, type RunCheckpointV4 } from '@content/v07SimTypes';
import { decodeCheckpointV4 } from '@platform/storageV4';
import {
  BOMB_FRAG_GRAZE_DIRECT,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_GRAZE_BASE,
  DEATHBOMB_WINDOW_TICKS,
  GAUGE_FULL,
  INPUT_BIT,
  PLAYFIELD_W_FX,
  RESPAWN_IFRAMES_TICKS,
} from '@sim/constants';
import { divTrunc, maxInt, minInt, scaleBps } from '@sim/math/fixed';
import {
  SLOW_FIELD_MIN_SCALE_BPS,
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPlayerShot,
  type EnemyBulletSlot,
  type EnemySlot,
  type HazardSlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import {
  CAPSTONE_III_MASK,
  MAX_MOVE_SPEED_FX,
  OVERHAUL_MASK,
  TROPHY_BOON_COUNT,
  TROPHY_MASK,
  TROPHY_MASK_SHIFT,
  effectiveFocusSpeedFx,
  effectiveMoveSpeedFx,
  effectiveGrazeRadiusFx,
  hasTrophyBoon,
  trophyBoonMagnitude,
  trophyBoonMask,
  trophySynergyOverclock,
} from '@sim/state/pilotStats';
import {
  cloneWorldState,
  computeStateHash,
  deserializeWorldState,
  serializeWorldState,
  type PlayerState,
  type WorldState,
} from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import {
  getLiveOverhaulContext,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { stepPlayerMovement } from '@sim/systems/movement';
import { grantFullDismantleTrophies } from '@sim/systems/progression';
import { trophyThermalSlowActive, trophyThermalSlowBpsAt } from '@sim/systems/stageMechanics';
import { stepPlayerWeapons } from '@sim/systems/weapons';
import { createV07WorldInit, createWorldFromV07Init, launchSpecFromWorldInit } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

/** Sector 1 with every scripted spawn removed so only an explicitly spawned boss / bullet exists. */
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
});

const COLOSSUS: BossId = 'boss_s1_colossus';
const CORE_BOSS_IDS: readonly BossId[] = Object.keys(REGISTRY.bosses).filter((id) => id.startsWith('boss_s')) as BossId[];
const CLASSIC_BOSS_IDS: readonly BossId[] = Object.keys(REGISTRY.bosses)
  .filter((id) => id.startsWith('boss_c'))
  .sort() as BossId[];
const WEAPON_IDS: readonly WeaponId[] = WEAPON_PLANE_ORDER;
const ALL_LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];
/** Any Rank-III Overhaul capstone (here the Spread family's, bit 2) switches every held boon to Synergy Overclock. */
const CAPSTONE_III = 1 << 2;

/** `combat.ts`'s per-graze Score (module-local there): pinned here so Citadel never moves it. */
const GRAZE_SCORE = 25;

interface WorldOpts {
  readonly mode?: 'solo' | 'coop';
  readonly weaponId?: WeaponId;
  readonly sectorId?: CampaignSectorId;
  readonly arcadePure?: boolean;
  readonly runKind?: 'campaign' | 'boss_practice' | 'drop_in';
}

/** A launched sortie in the quiet sector with the takeoff roll already finished and every pilot vulnerable. */
function makeWorld(opts: WorldOpts = {}): WorldState {
  const mode = opts.mode ?? 'solo';
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const init = createV07WorldInit({
    seed: 1,
    sectorId: opts.sectorId ?? 'sec_1_emerald_foothills',
    registry: REGISTRY,
    weapons: [weaponId, mode === 'coop' ? weaponId : null],
    mode,
    arcadePure: opts.arcadePure ?? false,
    runKind: opts.runKind ?? 'campaign',
  });
  const world = createWorldFromV07Init(init, REGISTRY);
  world.timeline.takeoffTicksRemaining = 0;
  world.timeline.takeoffTotalTicks = 0;
  for (const p of world.players) {
    p.iFrames = 0;
    p.prevX = p.x;
    p.prevY = p.y;
  }
  return world;
}

function at<T>(arr: readonly T[], index: number): T {
  return arr[index] as T;
}

function p1(world: WorldState): PlayerState {
  return at(world.players, 0);
}

function p2(world: WorldState): PlayerState {
  return at(world.players, 1);
}

function bossParts(world: WorldState): EnemySlot[] {
  const out: EnemySlot[] = [];
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = at(world.pools.enemies, i);
    if (slot.active && slot.bossPartId !== null) out.push(slot);
  }
  return out;
}

function turretSlots(world: WorldState): EnemySlot[] {
  return bossParts(world).filter((e) => e.uid !== world.boss.coreUid);
}

function coreSlot(world: WorldState): EnemySlot {
  const core = bossParts(world).find((e) => e.uid === world.boss.coreUid);
  if (core === undefined) throw new Error('boss core slot missing');
  return core;
}

function totalBossHpSub(world: WorldState): number {
  return bossParts(world).reduce((sum, e) => sum + e.hpSub, 0);
}

function damagePass(world: WorldState): void {
  stepPlayerDamageAndKills(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
}

/** A stationary `pilot` shot placed right on `target` for exactly `damageSub`. */
function shootPart(world: WorldState, target: EnemySlot, damageSub: number, pilot: 0 | 1 = 0): PlayerShotSlot {
  const s = at(world.pools.playerShots, allocPlayerShot(world));
  s.pilot = pilot;
  s.weaponId = at(world.players, pilot).weaponId;
  s.weaponLevel = at(world.players, pilot).weaponLevel;
  s.x = target.x;
  s.y = target.y;
  s.prevX = target.x;
  s.prevY = target.y;
  s.originX = target.x;
  s.originY = target.y;
  s.radiusFx = 256;
  s.damageSub = damageSub;
  s.pierceRemaining = 0;
  s.maxAgeTicks = 10;
  s.rangeFx = 92_160;
  s.spawnedTick = world.tick - 1;
  return s;
}

/**
 * Zeroes every spawned boss part (hardpoints and cores), settles the kills and the outcome, and steps the boss AI
 * so `parts_destroyed` bosses (S6, S10) stage their next phase's parts. A single-form boss keeps its cores at 1 HP
 * until the last phase, so every `activeFromPhase` hardpoint unfolds first. Ends on a Full Dismantle.
 */
function dismantleBoss(world: WorldState): void {
  const boss = world.boss;
  boss.entryRemainingTicks = 0;
  const lastPhase = REGISTRY.bosses[boss.bossId!].phases.length - 1;
  for (let guard = 0; guard < 12 && !world.boss.defeated && !world.boss.timedOut; guard++) {
    const holdCores = boss.formCount <= 1 && boss.phaseIndex < lastPhase;
    for (const e of bossParts(world)) e.hpSub = holdCores && isBossCoreUid(boss, e.uid) ? 1 : 0;
    damagePass(world);
    settleBossOutcome(world, REGISTRY);
    if (!world.boss.defeated && !world.boss.timedOut) stepBossAI(world, REGISTRY);
  }
}

/** A point enemy bullet sitting on the pilot's core hitbox. */
function bulletOnPilot(world: WorldState, p: PlayerState): EnemyBulletSlot {
  const b = at(world.pools.enemyBullets, allocEnemyBullet(world));
  b.x = p.x;
  b.y = p.y;
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
  return b;
}

/** A capsule beam firing straight down through the pilot's position (length `4 x graze radius`). */
function beamThroughPilot(world: WorldState, p: PlayerState): EnemyBulletSlot {
  const b = at(world.pools.enemyBullets, allocEnemyBullet(world));
  b.isBeam = true;
  b.logicalBeamId = 7;
  b.x = p.x;
  b.y = p.y - 2 * effectiveGrazeRadiusFx(p);
  b.angleAng = 256;
  b.lengthFx = 4 * effectiveGrazeRadiusFx(p);
  b.radiusFx = 256;
  b.maxAgeTicks = 600;
  return b;
}

function dropNapalm(world: WorldState, pilot: 0 | 1, x: number, y: number): HazardSlot {
  const h = at(world.pools.hazards, allocHazard(world));
  h.kind = 'napalm';
  h.pilot = pilot;
  h.x = x;
  h.y = y;
  h.radiusFx = 7_168;
  h.remainingTicks = 240;
  h.maxTicks = 240;
  return h;
}

function eventsOf(world: WorldState, type: string): readonly { kind: string; pilot: number }[] {
  const out: { kind: string; pilot: number }[] = [];
  for (let i = 0; i < world.events.count; i++) {
    const e = at(world.events.events, i);
    if (e.type === type) out.push({ kind: e.kind, pilot: e.pilot });
  }
  return out;
}

/** A stationary, high-HP non-boss air unit parked `aboveFx` above P1 (a damage sponge for the Zero-DPS live runs). */
function spawnDamageDummy(world: WorldState, aboveFx: number): EnemySlot {
  const e = at(world.pools.enemies, allocEnemy(world));
  e.enemyId = 'enemy_infantry_squad';
  e.layer = 'air';
  e.path = 'straight';
  e.x = p1(world).x;
  e.y = p1(world).y - aboveFx;
  e.spawnX = e.x;
  e.spawnY = e.y;
  e.vx = 0;
  e.vy = 0;
  e.hpSub = 50_000_000;
  e.maxHpSub = 50_000_000;
  e.armorBps = 0;
  e.radiusFx = 2_048;
  e.shutterOpen = true;
  return e;
}

function activeShots(world: WorldState): PlayerShotSlot[] {
  return world.pools.playerShots.filter((s) => s.active);
}

function hold(p: PlayerState, id: TrophyBoonId, overclock = false): void {
  p.upgradeMask |= (1 << TROPHY_BOONS[id].bit) | (overclock ? CAPSTONE_III : 0);
}

/* ------------------------------------------------------------------ */
/* Table                                                               */
/* ------------------------------------------------------------------ */

describe('Trophy Boon table', () => {
  it('six canonical boons own upgradeMask bits 9..14 in ordinal order, disjoint from the Overhaul families', () => {
    expect(TROPHY_BOON_COUNT).toBe(6);
    expect(TROPHY_MASK_SHIFT).toBe(9);
    expect(TROPHY_MASK).toBe(0x7e00);
    expect(OVERHAUL_MASK).toBe(0x1ff);
    expect(TROPHY_MASK & OVERHAUL_MASK).toBe(0);
    expect(CAPSTONE_III_MASK).toBe((1 << 2) | (1 << 5) | (1 << 8));
    expect(TROPHY_BOON_ORDER.map((id) => TROPHY_BOONS[id].bit)).toEqual([9, 10, 11, 12, 13, 14]);
    for (const id of TROPHY_BOON_ORDER) {
      const def = TROPHY_BOONS[id];
      expect(def.id, id).toBe(id);
      if (def.effect === 'thermal_slow') {
        expect(def.overclockValue, id).toBeLessThan(def.value);
      } else {
        expect(def.overclockValue, id).toBeGreaterThan(def.value);
      }
      expect(def.sourceBossIds.length, id).toBeGreaterThan(0);
    }
  });

  it('awards Citadel from Otakebi and Sovereign before the finale and on its dismantle', () => {
    expect(trophyBoonForBoss('boss_s6_otakebi')).toMatchObject({ id: 'trophy_gatekeeper', label: 'CITADEL' });
    expect(TROPHY_BOONS.trophy_sovereign.sourceBossIds).toEqual(['boss_s9_aegis_monolith', 'boss_s10_crimson_sovereign']);
  });

  it('every Core boss maps to exactly one boon (all six used) and every Classic boss to none', () => {
    expect(CORE_BOSS_IDS).toHaveLength(10);
    const granted = new Set<TrophyBoonId>();
    for (const bossId of CORE_BOSS_IDS) {
      const def = trophyBoonForBoss(bossId);
      expect(def, bossId).not.toBeNull();
      expect(def?.sourceBossIds.includes(bossId), bossId).toBe(true);
      granted.add(def?.id as TrophyBoonId);
    }
    expect([...granted].sort()).toEqual([...TROPHY_BOON_ORDER].sort());
    expect(CLASSIC_BOSS_IDS.length).toBeGreaterThan(0);
    for (const bossId of CLASSIC_BOSS_IDS) expect(trophyBoonForBoss(bossId), bossId).toBeNull();
  });

  it('magnitude is 0 without the bit, the base value with it, and the overclock value with any Rank-III capstone', () => {
    const p = { upgradeMask: 0 };
    for (const id of TROPHY_BOON_ORDER) {
      const def = TROPHY_BOONS[id];
      expect(hasTrophyBoon(p, def.bit), id).toBe(false);
      expect(trophyBoonMagnitude(p, def.bit, def), id).toBe(0);
      p.upgradeMask = 1 << def.bit;
      expect(hasTrophyBoon(p, def.bit), id).toBe(true);
      expect(trophySynergyOverclock(p), id).toBe(false);
      expect(trophyBoonMagnitude(p, def.bit, def), id).toBe(def.value);
      for (const capstone of [1 << 2, 1 << 5, 1 << 8]) {
        p.upgradeMask = (1 << def.bit) | capstone;
        expect(trophySynergyOverclock(p), id).toBe(true);
        expect(trophyBoonMagnitude(p, def.bit, def), id).toBe(def.overclockValue);
      }
    }
    // A capstone alone never overclocks; bits outside 9..14 never read as boons.
    p.upgradeMask = CAPSTONE_III;
    expect(trophySynergyOverclock(p)).toBe(false);
    expect(hasTrophyBoon(p, 8)).toBe(false);
    expect(hasTrophyBoon(p, 15)).toBe(false);
    expect(trophyBoonMask((1 << 15) | CAPSTONE_III)).toBe(0);
    expect(trophyBoonMask(0xffff)).toBe(TROPHY_MASK);
  });
});

/* ------------------------------------------------------------------ */
/* Full Dismantle grant                                                */
/* ------------------------------------------------------------------ */

describe('Full Dismantle grant (upgradeMask bits 9..14)', () => {
  it('Fully Dismantling each Core boss sets exactly its boon bit on the pilot', () => {
    for (const bossId of CORE_BOSS_IDS) {
      const world = makeWorld();
      spawnBoss(world, bossId, REGISTRY);
      expect(p1(world).upgradeMask, bossId).toBe(0);
      dismantleBoss(world);
      expect(world.boss.defeated, bossId).toBe(true);
      expect(world.boss.fullDismantled, bossId).toBe(true);
      expect(world.boss.timedOut, bossId).toBe(false);
      const bit = 1 << (trophyBoonForBoss(bossId)?.bit ?? -1);
      expect(p1(world).upgradeMask, bossId).toBe(bit);
      expect(trophyBoonMask(p1(world).upgradeMask), bossId).toBe(bit);
      expect(p1(world).upgradeMask & OVERHAUL_MASK, bossId).toBe(0);
    }
  });

  it('co-op: every pilot still in the sortie (Alive or DownedBeacon) gets the bit; a SittingOut pilot does not', () => {
    const world = makeWorld({ mode: 'coop' });
    const q2 = p2(world);
    q2.status = 'SittingOut';
    q2.lives = 0;
    spawnBoss(world, COLOSSUS, REGISTRY);
    dismantleBoss(world);
    expect(world.boss.fullDismantled).toBe(true);
    expect(p1(world).upgradeMask).toBe(1 << 9);
    expect(q2.upgradeMask).toBe(0);

    const downed = makeWorld({ mode: 'coop' });
    const d2 = p2(downed);
    d2.status = 'DownedBeacon';
    d2.beacon.active = true;
    spawnBoss(downed, COLOSSUS, REGISTRY);
    dismantleBoss(downed);
    expect(downed.boss.fullDismantled).toBe(true);
    expect([p1(downed).upgradeMask, d2.upgradeMask]).toEqual([1 << 9, 1 << 9]);
  });

  it('grantFullDismantleTrophies returns the granted bit, skips SittingOut / Eliminated / retired pilots and ignores Classic ids', () => {
    const world = makeWorld({ mode: 'coop' });
    expect(grantFullDismantleTrophies(world, REGISTRY, COLOSSUS)).toBe(9);
    expect([p1(world).upgradeMask, p2(world).upgradeMask]).toEqual([1 << 9, 1 << 9]);
    p2(world).status = 'SittingOut';
    expect(grantFullDismantleTrophies(world, REGISTRY, 'boss_s10_crimson_sovereign')).toBe(14);
    expect(p1(world).upgradeMask).toBe((1 << 9) | (1 << 14));
    expect(p2(world).upgradeMask).toBe(1 << 9);
    p2(world).status = 'Eliminated';
    expect(grantFullDismantleTrophies(world, REGISTRY, 'boss_s8_storm_kraken')).toBe(12);
    expect(p2(world).upgradeMask).toBe(1 << 9);
    p2(world).status = 'Alive';
    p2(world).active = false;
    expect(grantFullDismantleTrophies(world, REGISTRY, 'boss_s7_magma_behemoth')).toBe(11);
    expect(p2(world).upgradeMask).toBe(1 << 9);
    expect(p1(world).upgradeMask).toBe((1 << 9) | (1 << 14) | (1 << 12) | (1 << 11));
    expect(grantFullDismantleTrophies(world, REGISTRY, 'boss_c2_gantry')).toBe(0);
    expect(p1(world).upgradeMask).toBe((1 << 9) | (1 << 14) | (1 << 12) | (1 << 11));
  });

  it('a partial dismantle (a hardpoint left standing, or one that escaped) defeats the boss for zero trophy bits', () => {
    const world = makeWorld();
    spawnBoss(world, COLOSSUS, REGISTRY);
    world.boss.entryRemainingTicks = 0;
    // Unfold Phase 2 rear tender turrets so all 4 hardpoints are live, then leave 1 standing (3 of 4 broken).
    coreSlot(world).hpSub = Math.floor(coreSlot(world).maxHpSub * 0.5);
    stepBossAI(world, REGISTRY);
    for (const t of turretSlots(world).slice(1)) t.hpSub = 0;
    coreSlot(world).hpSub = 0;
    damagePass(world);
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(false);
    expect(world.boss.destroyedHardpoints).toBe(3);
    expect(p1(world).upgradeMask).toBe(0);

    const escaped = makeWorld();
    spawnBoss(escaped, COLOSSUS, REGISTRY);
    escaped.boss.escaped = true;
    dismantleBoss(escaped);
    expect(escaped.boss.defeated).toBe(true);
    expect(escaped.boss.fullDismantled).toBe(false);
    expect(p1(escaped).upgradeMask).toBe(0);
  });

  it('a timeout forfeits the defeat and grants zero trophy bits', () => {
    const world = makeWorld();
    spawnBoss(world, COLOSSUS, REGISTRY);
    world.boss.entryRemainingTicks = 0;
    world.boss.elapsedTicks = REGISTRY.bosses[COLOSSUS].timeoutTicks - 1;
    settleBossOutcome(world, REGISTRY);
    expect(world.boss.timedOut).toBe(true);
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.fullDismantled).toBe(false);
    expect(p1(world).upgradeMask).toBe(0);
  });

  it('a Classic boss Full Dismantle grants zero bits (no boon is authored for Classic ids)', () => {
    const world = makeWorld({ sectorId: 'classic_s2' });
    expect(world.rules.campaignMode).toBe('classic');
    spawnBoss(world, 'boss_c2_gantry', REGISTRY);
    dismantleBoss(world);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(p1(world).upgradeMask).toBe(0);
  });

  it('a rewards-disabled sortie (Boss Practice) Full Dismantles for zero trophy bits', () => {
    const world = makeWorld({ runKind: 'boss_practice' });
    expect(world.rules.rewardsEnabled).toBe(false);
    spawnBoss(world, COLOSSUS, REGISTRY);
    dismantleBoss(world);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.fullDismantles).toBe(0);
    expect(p1(world).upgradeMask).toBe(0);
  });

  it('Arcade Pure keeps the auto-grant (D-083 gates it on rewardsEnabled, not arcadePure); only the Module reroll is Arcade-Pure gated (D-034)', () => {
    const world = makeWorld({ arcadePure: true });
    expect(world.rules.arcadePure).toBe(true);
    expect(world.rules.rewardsEnabled).toBe(true);
    expect(p1(world).moduleRerollsRemaining).toBe(0);
    spawnBoss(world, COLOSSUS, REGISTRY);
    dismantleBoss(world);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.fullDismantles).toBe(1);
    expect(p1(world).upgradeMask).toBe(1 << 9);
    expect(p1(world).moduleRerollsRemaining).toBe(0);
  });

  it('the grant ORs one bit onto the existing Overhaul mask (bits 0..8 untouched) and is idempotent', () => {
    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = 0x1ff;
    spawnBoss(world, 'boss_s9_aegis_monolith', REGISTRY);
    dismantleBoss(world);
    expect(p.upgradeMask).toBe(0x1ff | (1 << 14));
    expect(p.upgradeMask & OVERHAUL_MASK).toBe(0x1ff);
    expect(p.upgradeMask & TROPHY_MASK).toBe(1 << 14);
    expect(grantFullDismantleTrophies(world, REGISTRY, 'boss_s9_aegis_monolith')).toBe(14);
    expect(p.upgradeMask).toBe(0x1ff | (1 << 14));
    spawnBoss(world, 'boss_s10_crimson_sovereign', REGISTRY);
    expect(p.trophyGuardUses).toBe(2); // The held Rank-III upgrades overclock the S9 reward.
  });
});

/* ------------------------------------------------------------------ */
/* trophy_iron_grit — hardpoint Capacitor                              */
/* ------------------------------------------------------------------ */

describe('trophy_iron_grit — boss hardpoint Capacitor', () => {
  function gaugeAfterHardpointKill(killerMask: number, killer: 0 | 1 = 0): number[] {
    const world = makeWorld({ mode: killer === 1 ? 'coop' : 'solo' });
    at(world.players, killer).upgradeMask = killerMask;
    for (const p of world.players) {
      p.shieldCharges = 0;
      p.capacitorGauge = 0;
    }
    spawnBoss(world, COLOSSUS, REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const turret = turretSlots(world)[0];
    if (turret === undefined) throw new Error('colossus turret missing');
    // The boss-DPS budget rail caps any single tick's part damage, so the part is left at 1 SubHp.
    turret.hpSub = 1;
    shootPart(world, turret, 1_000, killer);
    damagePass(world);
    expect(world.boss.destroyedHardpoints).toBe(1);
    return world.players.filter((p) => p.active).map((p) => p.capacitorGauge);
  }

  it('pays +50% (base) / +100% (Synergy Overclock) of the part Capacitor value on top of the plain 100% hardpoint credit', () => {
    const value = REGISTRY.bosses[COLOSSUS].parts.find((part) => part.role === 'turret')?.capacitorValue ?? -1;
    expect(value).toBeGreaterThan(0);
    expect(gaugeAfterHardpointKill(0)).toEqual([value]);
    expect(gaugeAfterHardpointKill(1 << 9)).toEqual([scaleBps(value, TROPHY_BOONS.trophy_iron_grit.value)]);
    expect(gaugeAfterHardpointKill((1 << 9) | CAPSTONE_III)).toEqual([scaleBps(value, TROPHY_BOONS.trophy_iron_grit.overclockValue)]);
    expect(TROPHY_BOONS.trophy_iron_grit.value).toBe(15_000);
    expect(TROPHY_BOONS.trophy_iron_grit.overclockValue).toBe(20_000);
  });

  it('co-op: the boon of the killer scales the team credit; an unboosted partner pays the plain value', () => {
    const value = REGISTRY.bosses[COLOSSUS].parts.find((part) => part.role === 'turret')?.capacitorValue ?? -1;
    expect(gaugeAfterHardpointKill((1 << 9) | CAPSTONE_III, 1)).toEqual([scaleBps(value, 20_000), scaleBps(value, 20_000)]);
    expect(gaugeAfterHardpointKill(0, 1)).toEqual([value, value]);
  });
});

/* ------------------------------------------------------------------ */
/* trophy_rail_feast — phase bomb fragments                            */
/* ------------------------------------------------------------------ */

describe('trophy_rail_feast — boss phase bomb fragments', () => {
  function worldForRailFeast(mask: number): WorldState {
    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = mask;
    spawnBoss(world, COLOSSUS, REGISTRY);
    expect(p.bombFragmentGauge).toBe(0);
    world.boss.entryRemainingTicks = 0;
    return world;
  }

  /** Drops the live core to `hpBps` of its maximum and lets the boss AI enter the phase that threshold opens. */
  function shiftToPhase(world: WorldState, hpBps: number): void {
    coreSlot(world).hpSub = divTrunc(coreSlot(world).maxHpSub * hpBps, BPS_ONE);
    settleBossOutcome(world, REGISTRY);
    stepBossAI(world, REGISTRY);
  }

  it('mints 25% (base) / 50% (Synergy Overclock) of a bomb per phase shift; spawn and unboosted pilots get nothing', () => {
    expect(TROPHY_BOONS.trophy_rail_feast.value).toBe(2_500);
    expect(TROPHY_BOONS.trophy_rail_feast.overclockValue).toBe(5_000);
    for (const [mask, expected] of [
      [0, 0],
      [1 << 9, 0],
      [1 << 10, scaleBps(GAUGE_FULL, 2_500)],
      [(1 << 10) | CAPSTONE_III, scaleBps(GAUGE_FULL, 5_000)],
    ] as const) {
      const world = worldForRailFeast(mask);
      const p = p1(world);
      shiftToPhase(world, 6_000);
      expect(world.boss.phaseIndex, String(mask)).toBe(1);
      expect(p.bombFragmentGauge, String(mask)).toBe(expected);
      expect(p.bombs, String(mask)).toBe(REGISTRY.weaponPlanes.wpn_spread.startBombs);
    }
  });

  it('pays on every shift (two shifts pay twice) and only to Alive pilots holding the boon', () => {
    const world = worldForRailFeast(1 << 10);
    const p = p1(world);
    shiftToPhase(world, 6_000);
    expect(world.boss.phaseIndex).toBe(1);
    shiftToPhase(world, 3_000);
    expect(world.boss.phaseIndex).toBe(2);
    expect(p.bombFragmentGauge).toBe(2 * scaleBps(GAUGE_FULL, 2_500));

    const downedWorld = makeWorld({ mode: 'coop' });
    hold(p1(downedWorld), 'trophy_rail_feast');
    hold(p2(downedWorld), 'trophy_rail_feast');
    p2(downedWorld).status = 'DownedBeacon';
    p2(downedWorld).beacon.active = true;
    spawnBoss(downedWorld, COLOSSUS, REGISTRY);
    downedWorld.boss.entryRemainingTicks = 0;
    shiftToPhase(downedWorld, 6_000);
    expect(p1(downedWorld).bombFragmentGauge).toBe(scaleBps(GAUGE_FULL, 2_500));
    expect(p2(downedWorld).bombFragmentGauge).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* trophy_kiln_heart — thermal slow                                    */
/* ------------------------------------------------------------------ */

describe('trophy_kiln_heart — thermal-zone bullet slow', () => {
  const kiln = TROPHY_BOONS.trophy_kiln_heart;
  /** The live slow scale a pilot holding `mask` grants: the boon magnitude read from the table, floored at the slow-field floor. */
  const kilnScale = (mask: number): number => maxInt(SLOW_FIELD_MIN_SCALE_BPS, trophyBoonMagnitude({ upgradeMask: mask }, kiln.bit, kiln));

  function bulletTravelAfterOneTick(mask: number, setup: (world: WorldState, b: EnemyBulletSlot) => void): number {
    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = mask;
    const startX = p.x + 2_048;
    const b = at(world.pools.enemyBullets, allocEnemyBullet(world));
    b.x = startX;
    b.y = p.y;
    b.vx = 1_000;
    b.vy = 0;
    b.radiusFx = 256;
    b.maxAgeTicks = 600;
    setup(world, b);
    stepMotionAndEnemyAI(world, REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    return b.x - startX;
  }

  /** A live stage slag zone (full-height rect column) centred on (`x`, `y`). */
  function stageSlag(world: WorldState, kind: 'slag_pool' | 'slag_jet', x: number, y: number, halfWFx: number): HazardSlot {
    const h = at(world.pools.hazards, allocHazard(world));
    h.kind = kind;
    h.shape = 'rect';
    h.pilot = -1;
    h.x = x;
    h.y = y;
    h.halfWFx = halfWFx;
    h.halfHFx = 46_080;
    h.radiusFx = halfWFx;
    h.remainingTicks = 240;
    h.maxTicks = 240;
    return h;
  }

  it('slows non-beam enemy bullets inside a live napalm patch of the owner to the boon magnitude (read live from the table)', () => {
    // The magnitude is table-driven (base and Synergy Overclock may differ) and never drops below the slow-field floor.
    expect(kilnScale(1 << kiln.bit)).toBeGreaterThanOrEqual(SLOW_FIELD_MIN_SCALE_BPS);
    expect(kilnScale((1 << kiln.bit) | CAPSTONE_III)).toBeGreaterThanOrEqual(SLOW_FIELD_MIN_SCALE_BPS);
    expect(kilnScale(1 << kiln.bit)).toBeLessThan(BPS_ONE);
    const ownPatch = (world: WorldState, b: EnemyBulletSlot): void => {
      const p = p1(world);
      dropNapalm(world, 0, p.x, p.y);
      expect(b.x).toBeGreaterThan(p.x);
    };
    expect(bulletTravelAfterOneTick(0, ownPatch)).toBe(1_000);
    expect(bulletTravelAfterOneTick(1 << 9, ownPatch)).toBe(1_000);
    expect(bulletTravelAfterOneTick(1 << kiln.bit, ownPatch)).toBe(scaleBps(1_000, kilnScale(1 << kiln.bit)));
    expect(bulletTravelAfterOneTick((1 << kiln.bit) | CAPSTONE_III, ownPatch)).toBe(scaleBps(1_000, kilnScale((1 << kiln.bit) | CAPSTONE_III)));
  });

  it('a live shatter pulse of the owner slows bullets exactly like a napalm patch; a partner-owned one does not', () => {
    const pulse = (world: WorldState, pilot: 0 | 1): HazardSlot => {
      const p = p1(world);
      const h = at(world.pools.hazards, allocHazard(world));
      h.kind = 'shatter_pulse';
      h.pilot = pilot;
      h.x = p.x;
      h.y = p.y;
      h.radiusFx = 12_288;
      h.remainingTicks = 12;
      h.maxTicks = 12;
      return h;
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, (w) => void pulse(w, 0))).toBe(scaleBps(1_000, kilnScale(1 << kiln.bit)));
    expect(bulletTravelAfterOneTick(0, (w) => void pulse(w, 0))).toBe(1_000);
    expect(bulletTravelAfterOneTick(1 << kiln.bit, (w) => void pulse(w, 1))).toBe(1_000);
  });

  it('active stage slag pools and slag jets near the owner slow bullets too; a telegraphing zone does not', () => {
    const inColumn = (world: WorldState): void => {
      const p = p1(world);
      stageSlag(world, 'slag_jet', p.x, p.y, 12_288);
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, inColumn)).toBe(scaleBps(1_000, kilnScale(1 << kiln.bit)));
    expect(bulletTravelAfterOneTick(0, inColumn)).toBe(1_000);
    const inPool = (world: WorldState): void => {
      const p = p1(world);
      stageSlag(world, 'slag_pool', p.x + 2_560, p.y, 12_288);
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, inPool)).toBe(scaleBps(1_000, kilnScale(1 << kiln.bit)));
    const telegraphing = (world: WorldState): void => {
      const p = p1(world);
      stageSlag(world, 'slag_jet', p.x, p.y, 12_288).telegraphTicks = 30;
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, telegraphing)).toBe(1_000);
  });

  it('never slows outside the patch, under a telegraphing or a partner-owned patch, without the boon, or against beams', () => {
    const outside = (world: WorldState): void => {
      dropNapalm(world, 0, p1(world).x + 20_480, p1(world).y);
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, outside)).toBe(1_000);

    const telegraph = (world: WorldState): void => {
      dropNapalm(world, 0, p1(world).x, p1(world).y).telegraphTicks = 30;
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, telegraph)).toBe(1_000);

    const foreign = makeWorld({ mode: 'coop' });
    hold(p1(foreign), 'trophy_kiln_heart');
    expect(trophyThermalSlowBpsAt(foreign, REGISTRY, p1(foreign).x, p1(foreign).y)).toBe(10_000);
    dropNapalm(foreign, 1, p1(foreign).x, p1(foreign).y);
    expect(trophyThermalSlowBpsAt(foreign, REGISTRY, p1(foreign).x, p1(foreign).y)).toBe(10_000);

    const beam = (world: WorldState, b: EnemyBulletSlot): void => {
      dropNapalm(world, 0, p1(world).x, p1(world).y);
      b.isBeam = true;
    };
    expect(bulletTravelAfterOneTick(1 << kiln.bit, beam)).toBe(1_000);
  });

  it('trophyThermalSlowBpsAt reports the owner’s magnitude inside a live patch of the owner, inside the inclusive radius', () => {
    const world = makeWorld({ mode: 'coop' });
    hold(p1(world), 'trophy_kiln_heart');
    hold(p2(world), 'trophy_kiln_heart', true);
    dropNapalm(world, 0, 10_000, 10_000);
    // The patch belongs to P1 (base magnitude); P2's overclocked boon never leaks into it.
    const ownerScale = maxInt(SLOW_FIELD_MIN_SCALE_BPS, kiln.value);
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 10_000, 10_000)).toBe(ownerScale);
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 10_000 + 7_168, 10_000)).toBe(ownerScale);
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 10_000 + 7_169, 10_000)).toBe(10_000);
  });

  it('a stage slag zone slows only while its owner fights within reach of it, and only bullets inside the zone', () => {
    const world = makeWorld();
    hold(p1(world), 'trophy_kiln_heart');
    const p = p1(world);
    p.x = 20_000;
    p.y = 10_000;
    const zone = stageSlag(world, 'slag_jet', 40_000, 46_080, 4_096);
    expect(zone.telegraphTicks).toBe(0);
    // Owner inside 96 px of the column, bullet inside it: slowed.
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 40_000, 20_000)).toBe(kilnScale(1 << kiln.bit));
    // Same bullet, owner 160 px away from the column: full speed.
    p.x = 2_048;
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 40_000, 20_000)).toBe(BPS_ONE);
    // Owner next to the column but the bullet outside it: full speed.
    p.x = 36_000;
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 50_000, 20_000)).toBe(BPS_ONE);
    // A telegraphing column is not molten yet.
    p.x = 40_000;
    zone.telegraphTicks = 10;
    expect(trophyThermalSlowBpsAt(world, REGISTRY, 40_000, 20_000)).toBe(BPS_ONE);
  });

  it('trophyThermalSlowActive gates on the Kiln-Heart bit alone: no other trophy bit switches the slow on', () => {
    const world = makeWorld();
    expect(trophyThermalSlowActive(world, REGISTRY)).toBe(false);
    p1(world).upgradeMask = TROPHY_MASK & ~(1 << kiln.bit);
    expect(trophyThermalSlowActive(world, REGISTRY)).toBe(false);
    dropNapalm(world, 0, p1(world).x, p1(world).y);
    expect(trophyThermalSlowBpsAt(world, REGISTRY, p1(world).x, p1(world).y)).toBe(BPS_ONE);
    hold(p1(world), 'trophy_kiln_heart');
    expect(trophyThermalSlowActive(world, REGISTRY)).toBe(true);
    expect(trophyThermalSlowBpsAt(world, REGISTRY, p1(world).x, p1(world).y)).toBe(kilnScale(TROPHY_MASK));
  });
});

/* ------------------------------------------------------------------ */
/* trophy_sky_reef — crosswind speed                                   */
/* ------------------------------------------------------------------ */

describe('trophy_sky_reef — crosswind speed', () => {
  function dxWithWind(mask: number, windFx: number, input: number, withTable = true): { dx: number; base: number } {
    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = mask;
    p.x = divTrunc(PLAYFIELD_W_FX, 2);
    p.y = 46_080;
    p.prevX = p.x;
    p.prevY = p.y;
    world.stageWindForceFx = windFx;
    const base = (input & INPUT_BIT.FOCUS) !== 0 ? effectiveFocusSpeedFx(p) : effectiveMoveSpeedFx(p);
    stepPlayerMovement(world, [input, 0], REGISTRY.weaponPlanes, withTable ? REGISTRY.trophyBoons : undefined);
    return { dx: p.x - p.prevX, base };
  }

  /** The boosted chassis speed: the boon magnitude of the base speed, capped at the chassis ceiling `MAX_MOVE_SPEED_FX`. */
  const boosted = (speedFx: number, bps: number): number => minInt(MAX_MOVE_SPEED_FX, scaleBps(speedFx, bps));

  it('rides any live crosswind at +15% (base) / +30% (Synergy Overclock) chassis speed, never past the chassis ceiling; calm air is unaffected', () => {
    expect(TROPHY_BOONS.trophy_sky_reef.value).toBe(11_500);
    expect(TROPHY_BOONS.trophy_sky_reef.overclockValue).toBe(13_000);
    expect(MAX_MOVE_SPEED_FX).toBe(864);
    const right = INPUT_BIT.RIGHT;
    const calm = dxWithWind((1 << 12) | CAPSTONE_III, 0, right);
    expect(calm.dx).toBe(calm.base);
    const tail = dxWithWind(0, 40, right);
    expect(tail.dx).toBe(tail.base + 40);
    const none = dxWithWind(1 << 9, 40, right);
    expect(none.dx).toBe(none.base + 40);
    const base = dxWithWind(1 << 12, 40, right);
    expect(base.dx).toBe(boosted(base.base, 11_500) + 40);
    // +30% of the 736 fx/t spread chassis is 956: the boost is clamped to the 864 fx/t chassis ceiling.
    const overclock = dxWithWind((1 << 12) | CAPSTONE_III, 40, right);
    expect(overclock.base).toBe(effectiveMoveSpeedFx(p1(makeWorld())));
    expect(scaleBps(overclock.base, 13_000)).toBeGreaterThan(MAX_MOVE_SPEED_FX);
    expect(overclock.dx).toBe(MAX_MOVE_SPEED_FX + 40);
    const focus = dxWithWind((1 << 12), 40, right | INPUT_BIT.FOCUS);
    expect(focus.base).toBe(effectiveMoveSpeedFx(p1(makeWorld())) >> 1);
    expect(focus.dx).toBe(boosted(focus.base, 11_500) + 40);
  });

  it('needs the registry table, and a live boss crosswind outranks the stage wind (a spent or defeated boss wind falls back)', () => {
    const right = INPUT_BIT.RIGHT;
    const noTable = dxWithWind(1 << 12, 40, right, false);
    expect(noTable.dx).toBe(noTable.base + 40);

    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = (1 << 12) | CAPSTONE_III;
    p.x = divTrunc(PLAYFIELD_W_FX, 2);
    p.y = 46_080;
    p.prevX = p.x;
    p.prevY = p.y;
    world.stageWindForceFx = 40;
    world.boss.active = true;
    world.boss.windActiveTicks = 5;
    world.boss.windForceFx = -10;
    stepPlayerMovement(world, [right, 0], REGISTRY.weaponPlanes, REGISTRY.trophyBoons);
    expect(p.x - p.prevX).toBe(boosted(effectiveMoveSpeedFx(p), 13_000) - 10);

    // A spent boss wind falls back to the stage wind; a defeated boss never blows.
    p.x = divTrunc(PLAYFIELD_W_FX, 2);
    p.prevX = p.x;
    world.boss.windActiveTicks = 0;
    stepPlayerMovement(world, [right, 0], REGISTRY.weaponPlanes, REGISTRY.trophyBoons);
    expect(p.x - p.prevX).toBe(boosted(effectiveMoveSpeedFx(p), 13_000) + 40);
    p.x = divTrunc(PLAYFIELD_W_FX, 2);
    p.prevX = p.x;
    world.boss.windActiveTicks = 5;
    world.boss.defeated = true;
    stepPlayerMovement(world, [right, 0], REGISTRY.weaponPlanes, REGISTRY.trophyBoons);
    expect(p.x - p.prevX).toBe(boosted(effectiveMoveSpeedFx(p), 13_000) + 40);
  });
});

/* ------------------------------------------------------------------ */
/* trophy_gatekeeper — beam-graze Capacitor                           */
/* ------------------------------------------------------------------ */

describe('trophy_gatekeeper — beam-graze Capacitor', () => {
  /**
   * One graze against P1. A shieldless pilot banks graze credit into the Capacitor gauge (`2 x CAPACITOR_GRAZE_BASE`);
   * a full-shield pilot routes the 25% overflow of that credit into bomb fragments instead.
   */
  function grazeOnce(mask: number, isBeam: boolean, fullShield: boolean): { cap: number; frags: number; score: number } {
    const world = makeWorld();
    const p = p1(world);
    p.upgradeMask = mask;
    p.shieldCharges = fullShield ? p.combatStats.maxShieldCharges : 0;
    p.capacitorGauge = 0;
    p.bombFragmentGauge = 0;
    p.bombs = 0;
    if (isBeam) {
      beamThroughPilot(world, p);
    } else {
      bulletOnPilot(world, p).x = p.x + divTrunc(effectiveGrazeRadiusFx(p), 2);
    }
    stepGrazeRing(world, REGISTRY);
    expect(p.stats.grazes).toBe(1);
    return { cap: p.capacitorGauge, frags: p.bombFragmentGauge, score: world.economy.score };
  }

  it('pays 2x (base) / 3x (Synergy Overclock) Capacitor on beam grazes only; fragments, Score and bullet grazes stay put', () => {
    expect(TROPHY_BOONS.trophy_gatekeeper.value).toBe(20_000);
    expect(TROPHY_BOONS.trophy_gatekeeper.overclockValue).toBe(30_000);
    const shieldless = 2 * CAPACITOR_GRAZE_BASE;
    const plain = grazeOnce(0, true, false);
    expect(plain).toEqual({ cap: shieldless, frags: BOMB_FRAG_GRAZE_DIRECT, score: GRAZE_SCORE });
    expect(grazeOnce(1 << 9, true, false)).toEqual(plain);
    expect(grazeOnce(1 << 13, false, false)).toEqual(plain);
    expect(grazeOnce((1 << 13) | CAPSTONE_III, false, false)).toEqual(plain);
    expect(grazeOnce(1 << 13, true, false)).toEqual({ ...plain, cap: 2 * shieldless });
    expect(grazeOnce((1 << 13) | CAPSTONE_III, true, false)).toEqual({ ...plain, cap: 3 * shieldless });

    // Full shields: the (base-rate) credit overflows at the flat 25% into bomb fragments (direct graze fragments unchanged).
    const held = grazeOnce(0, true, true);
    expect(held).toEqual({ cap: 0, frags: BOMB_FRAG_GRAZE_DIRECT + scaleBps(CAPACITOR_GRAZE_BASE, 2_500), score: GRAZE_SCORE });
    expect(grazeOnce(1 << 13, true, true).frags).toBe(BOMB_FRAG_GRAZE_DIRECT + scaleBps(2 * CAPACITOR_GRAZE_BASE, 2_500));
    expect(grazeOnce((1 << 13) | CAPSTONE_III, true, true).frags).toBe(BOMB_FRAG_GRAZE_DIRECT + scaleBps(3 * CAPACITOR_GRAZE_BASE, 2_500));
    expect(grazeOnce((1 << 13) | CAPSTONE_III, false, true)).toEqual(held);
  });

  it('a logical beam pays once per 30-tick cooldown, never during sector-clear invulnerability or i-frames', () => {
    const world = makeWorld();
    const p = p1(world);
    hold(p, 'trophy_gatekeeper');
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    const beam = beamThroughPilot(world, p);
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(4 * CAPACITOR_GRAZE_BASE);
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(4 * CAPACITOR_GRAZE_BASE);
    world.tick += 30;
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(8 * CAPACITOR_GRAZE_BASE);
    expect(beam.active).toBe(true);

    world.tick += 30;
    p.iFrames = 1;
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(8 * CAPACITOR_GRAZE_BASE);
    p.iFrames = 0;
    world.timeline.sectorClearInvuln = true;
    stepGrazeRing(world, REGISTRY);
    expect(p.capacitorGauge).toBe(8 * CAPACITOR_GRAZE_BASE);
    expect(p.stats.grazes).toBe(2);
  });

  it('scales the whole graze credit by the boon magnitude (a non-integer multiple pays its exact fraction)', () => {
    const base = TROPHY_BOONS.trophy_gatekeeper;
    const HALF_AGAIN: ContentRegistry = createTestRegistry({
      trophyBoons: { ...TROPHY_BOONS, trophy_gatekeeper: { ...base, value: 15_000, overclockValue: 15_000 } },
    });
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: HALF_AGAIN, weapons: ['wpn_spread', null] }),
      HALF_AGAIN,
    );
    world.timeline.takeoffTicksRemaining = 0;
    world.timeline.takeoffTotalTicks = 0;
    const p = p1(world);
    p.iFrames = 0;
    hold(p, 'trophy_gatekeeper');
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    // A shieldless graze banks `2 x CAPACITOR_GRAZE_BASE`; at ×1.5 the whole credit is scaled (never `scaleBps(1, …)`).
    beamThroughPilot(world, p);
    stepGrazeRing(world, HALF_AGAIN);
    expect(p.stats.grazes).toBe(1);
    expect(p.capacitorGauge).toBe(scaleBps(2 * CAPACITOR_GRAZE_BASE, 15_000));
    expect(p.capacitorGauge).toBe(3 * CAPACITOR_GRAZE_BASE);
  });
});

/* ------------------------------------------------------------------ */
/* trophy_sovereign — fatal guard                                      */
/* ------------------------------------------------------------------ */

describe('trophy_sovereign — fatal-hit negation per boss fight', () => {
  function armedWorld(mask: number): WorldState {
    const world = makeWorld();
    p1(world).upgradeMask = mask;
    spawnBoss(world, COLOSSUS, REGISTRY);
    const p = p1(world);
    p.shieldCharges = 0;
    p.bombs = 0;
    return world;
  }

  function hitPilot(world: WorldState, p: PlayerState): void {
    p.iFrames = 0;
    const b = bulletOnPilot(world, p);
    stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(b.active).toBe(false);
  }

  it('spawnBoss arms one (base) / two (Synergy Overclock) negated fatal hits, zero without the boon', () => {
    expect(TROPHY_BOONS.trophy_sovereign.value).toBe(1);
    expect(TROPHY_BOONS.trophy_sovereign.overclockValue).toBe(2);
    expect(p1(armedWorld(0)).trophyGuardUses).toBe(0);
    expect(p1(armedWorld(1 << 13)).trophyGuardUses).toBe(0);
    expect(p1(armedWorld(1 << 14)).trophyGuardUses).toBe(1);
    expect(p1(armedWorld((1 << 14) | CAPSTONE_III)).trophyGuardUses).toBe(2);
  });

  it('a fatal hit is negated: the pilot stays Alive with respawn i-frames and a sovereign_guard cue, then the next hit kills', () => {
    const world = armedWorld(1 << 14);
    const p = p1(world);
    const lives = p.lives;
    expect(world.timeline.sectorNoHitValid).toBe(true);
    hitPilot(world, p);
    expect(world.timeline.sectorNoHitValid).toBe(false); // the guard saves the life, not the no-hit bonus
    expect(p.status).toBe('Alive');
    expect(p.lives).toBe(lives);
    expect(p.stats.deaths).toBe(0);
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(p.trophyGuardUses).toBe(0);
    expect(eventsOf(world, 'shield_shatter')).toEqual([{ kind: 'sovereign_guard', pilot: 0 }]);
    expect(eventsOf(world, 'player_death')).toEqual([]);

    hitPilot(world, p);
    expect(p.stats.deaths).toBe(1);
    expect(p.lives).toBe(lives - 1);
    expect(eventsOf(world, 'shield_shatter')).toEqual([{ kind: 'sovereign_guard', pilot: 0 }]);
    expect(eventsOf(world, 'player_death')).toEqual([{ kind: '', pilot: 0 }]);
  });

  it('Synergy Overclock negates two fatal hits in the same fight', () => {
    const world = armedWorld((1 << 14) | CAPSTONE_III);
    const p = p1(world);
    hitPilot(world, p);
    expect([p.status, p.trophyGuardUses, p.stats.deaths]).toEqual(['Alive', 1, 0]);
    hitPilot(world, p);
    expect([p.status, p.trophyGuardUses, p.stats.deaths]).toEqual(['Alive', 0, 0]);
    expect(eventsOf(world, 'shield_shatter').map((e) => e.kind)).toEqual(['sovereign_guard', 'sovereign_guard']);
    hitPilot(world, p);
    expect(p.stats.deaths).toBe(1);
    expect(eventsOf(world, 'shield_shatter')).toHaveLength(2);
  });

  it('without the boon the same hit kills; shields and the deathbomb window outrank the guard', () => {
    const bare = armedWorld(0);
    const q = p1(bare);
    hitPilot(bare, q);
    expect(q.stats.deaths).toBe(1);
    expect(eventsOf(bare, 'shield_shatter')).toEqual([]);

    const world = armedWorld(1 << 14);
    const p = p1(world);
    p.shieldCharges = 1;
    hitPilot(world, p);
    expect(p.shieldCharges).toBe(0);
    expect(p.trophyGuardUses).toBe(1);
    p.iFrames = 0;
    p.bombs = 1;
    hitPilot(world, p);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.trophyGuardUses).toBe(1);
    expect(eventsOf(world, 'shield_shatter').map((e) => e.kind)).toEqual(['']);
  });

  it('a bomb held in stock never skips the guard: an un-bombed deathbomb window is negated by Sovereign instead of dying', () => {
    expect(DEATHBOMB_WINDOW_TICKS).toBe(3);
    const world = armedWorld(1 << 14);
    const p = p1(world);
    const lives = p.lives;
    p.bombs = 1;
    // With a bomb in stock the hit opens the deathbomb window (the bomb still outranks the guard).
    hitPilot(world, p);
    expect(p.status).toBe('PendingDeathbomb');
    expect(p.trophyGuardUses).toBe(1);
    // The window runs out with the bomb still held: the guard negates the fatal hit, the bomb is not spent.
    for (let i = 0; i < DEATHBOMB_WINDOW_TICKS; i++) stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.status).toBe('Alive');
    expect(p.deathbombWindowTicks).toBe(0);
    expect(p.trophyGuardUses).toBe(0);
    expect(p.bombs).toBe(1);
    expect(p.stats.bombsUsed).toBe(0);
    expect(p.stats.deaths).toBe(0);
    expect(p.lives).toBe(lives);
    expect(p.iFrames).toBe(RESPAWN_IFRAMES_TICKS);
    expect(eventsOf(world, 'shield_shatter')).toEqual([{ kind: 'sovereign_guard', pilot: 0 }]);
    expect(eventsOf(world, 'player_death')).toEqual([]);
    // The guard is spent: the next un-bombed window settles as a death.
    p.iFrames = 0;
    hitPilot(world, p);
    expect(p.status).toBe('PendingDeathbomb');
    for (let i = 0; i < DEATHBOMB_WINDOW_TICKS; i++) stepCollisionsShatterAndBeacons(world, REGISTRY);
    expect(p.stats.deaths).toBe(1);
    expect(p.lives).toBe(lives - 1);
    expect(eventsOf(world, 'shield_shatter')).toHaveLength(1);
    expect(eventsOf(world, 'player_death')).toEqual([{ kind: '', pilot: 0 }]);
  });

  it('the guard refills at every spawnBoss (once per boss fight), for active pilots only', () => {
    const world = makeWorld({ mode: 'coop' });
    hold(p1(world), 'trophy_sovereign');
    hold(p2(world), 'trophy_sovereign');
    p2(world).active = false;
    spawnBoss(world, COLOSSUS, REGISTRY);
    expect([p1(world).trophyGuardUses, p2(world).trophyGuardUses]).toEqual([1, 0]);
    p1(world).trophyGuardUses = 0;
    spawnBoss(world, 'boss_s10_crimson_sovereign', REGISTRY);
    expect(p1(world).trophyGuardUses).toBe(1);
    p1(world).active = false;
    spawnBoss(world, COLOSSUS, REGISTRY);
    expect(p1(world).trophyGuardUses).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* Zero-DPS proof (D-083)                                              */
/* ------------------------------------------------------------------ */

describe('Zero-DPS proof: all six trophy bits never change shot damage', () => {
  const ALL_TROPHIES = TROPHY_MASK;

  /** Fires the first volley of P1 and returns every live shot plus the owner mask each one carries. */
  function volley(weaponId: WeaponId, level: WeaponLevel, mask: number): { shots: PlayerShotSlot[]; masks: number[] } {
    const world = makeWorld({ weaponId });
    const p = p1(world);
    p.weaponLevel = level;
    p.upgradeMask = mask;
    stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
    const shots = activeShots(world);
    expect(shots.length, `${weaponId} L${level}`).toBeGreaterThan(0);
    return { shots, masks: shots.map((s) => s.upgradeMask) };
  }

  it('the first volley of all 6 weapons at all 6 levels differs only in mask-derived metadata (never damageSub or geometry)', () => {
    // `upgradeMask` is stamped on every shot; the Flamer additionally writes its fire-time volley stamp into
    // `anchorPulseInterval` whenever the owner mask is non-zero (`TAG.stamp = mask === 0 ? 0 : volleyStamp(...)`),
    // a pure geometry tag for Overhaul calibration (shape only: below the White-Hot `1 << 20` bit).
    const shape = (s: PlayerShotSlot): Record<string, unknown> =>
      JSON.parse(JSON.stringify({ ...s, upgradeMask: 0, anchorPulseInterval: 0 })) as Record<string, unknown>;
    for (const weaponId of WEAPON_IDS) {
      for (const level of ALL_LEVELS) {
        const tag = `${weaponId} L${level}`;
        const plain = volley(weaponId, level, 0);
        const toned = volley(weaponId, level, ALL_TROPHIES);
        expect(plain.masks, tag).toEqual(plain.masks.map(() => 0));
        expect(toned.masks, tag).toEqual(toned.masks.map(() => ALL_TROPHIES));
        expect(toned.shots.length, tag).toBe(plain.shots.length);
        for (let i = 0; i < plain.shots.length; i++) {
          const a = plain.shots[i]!;
          const b = toned.shots[i]!;
          const diff = Object.keys({ ...a, ...b }).filter(
            (k) => JSON.stringify((a as unknown as Record<string, unknown>)[k]) !== JSON.stringify((b as unknown as Record<string, unknown>)[k]),
          );
          expect(diff.filter((k) => k !== 'upgradeMask' && k !== 'anchorPulseInterval'), `${tag} #${i}`).toEqual([]);
          if (diff.includes('anchorPulseInterval')) {
            expect([weaponId, a.anchorPulseInterval, b.anchorPulseInterval > 0, b.anchorPulseInterval < (1 << 20)], `${tag} #${i}`).toEqual(['wpn_flamer', 0, true, true]);
          }
          expect(b.damageSub, `${tag} #${i}`).toBe(a.damageSub);
          expect(a.damageSub, `${tag} #${i}`).toBeGreaterThan(0);
        }
        expect(toned.shots.map(shape), tag).toEqual(plain.shots.map(shape));
      }
    }
  });

  it('a volley teleported onto a non-boss unit and onto the live Colossus core deals identical damage for every weapon', () => {
    for (const weaponId of WEAPON_IDS) {
      for (const onBoss of [false, true]) {
        const dealt = (mask: number): number => {
          const world = makeWorld({ weaponId });
          const p = p1(world);
          if (onBoss) {
            spawnBoss(world, COLOSSUS, REGISTRY);
            // Park the rig on its hover line and fan the parts out to their mount offsets (one AI tick).
            world.boss.y = REGISTRY.bosses[COLOSSUS].hoverYFx;
            world.boss.entryRemainingTicks = 0;
            stepBossAI(world, REGISTRY);
          }
          p.upgradeMask = mask;
          const sponge = onBoss ? undefined : spawnDamageDummy(world, 20_480);
          const before = onBoss ? totalBossHpSub(world) : (sponge?.hpSub ?? 0);
          stepPlayerWeapons(world, [INPUT_BIT.FIRE, 0], REGISTRY, getLiveOverhaulContext(world, REGISTRY));
          const target = onBoss ? coreSlot(world) : sponge;
          if (target === undefined) throw new Error('damage target missing');
          for (const s of activeShots(world)) {
            s.x = target.x;
            s.y = target.y;
            s.prevX = target.x;
            s.prevY = target.y;
            s.originX = target.x;
            s.originY = target.y;
          }
          damagePass(world);
          return before - (onBoss ? totalBossHpSub(world) : (sponge?.hpSub ?? 0));
        };
        const tag = `${weaponId} ${onBoss ? 'boss core' : 'non-boss'}`;
        const plain = dealt(0);
        expect(plain, tag).toBeGreaterThan(0);
        expect(dealt(ALL_TROPHIES), tag).toBe(plain);
      }
    }
  });

  it('240 ticks of live fire against a damage sponge leave every other hashed field identical', () => {
    /** Zeroes exactly the mask-derived fields: the owner mask on pilots / shots and the Flamer's fire-time volley stamp. */
    function stripMaskDerived(world: WorldState): void {
      for (const p of world.players) p.upgradeMask = 0;
      for (const s of world.pools.playerShots) {
        s.upgradeMask = 0;
        if (s.active && s.weaponId === 'wpn_flamer') s.anchorPulseInterval = 0;
      }
    }
    for (const weaponId of WEAPON_IDS) {
      const live = (mask: number): WorldState => {
        const world = makeWorld({ weaponId });
        p1(world).upgradeMask = mask;
        spawnDamageDummy(world, 20_480);
        for (let t = 0; t < 240; t++) stepWorld(world, INPUT_BIT.FIRE, 0, REGISTRY);
        return world;
      };
      const plain = live(0);
      const toned = live(ALL_TROPHIES);
      expect(computeStateHash(toned), weaponId).not.toBe(computeStateHash(plain));
      expect(toned.players.map((p) => p.upgradeMask), weaponId).toEqual([ALL_TROPHIES, 0]);
      const plainShots = activeShots(plain);
      const tonedShots = activeShots(toned);
      expect(plainShots.every((s) => s.upgradeMask === 0 && s.anchorPulseInterval === 0), weaponId).toBe(true);
      expect(tonedShots.every((s) => s.upgradeMask === ALL_TROPHIES), weaponId).toBe(true);
      expect(
        tonedShots.every((s) => s.anchorPulseInterval === 0 || (s.weaponId === 'wpn_flamer' && s.anchorPulseInterval < (1 << 20))),
        weaponId,
      ).toBe(true);
      stripMaskDerived(plain);
      stripMaskDerived(toned);
      expect(computeStateHash(toned), weaponId).toBe(computeStateHash(plain));
      // Live fire actually happened: shots are still in flight or the sponge has taken damage (hash-equal in both).
      const spongeDamaged = toned.pools.enemies.some((e) => e.active && e.hpSub < e.maxHpSub);
      expect(plainShots.length > 0 || spongeDamaged, weaponId).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Co-op independence & persistence                                    */
/* ------------------------------------------------------------------ */

describe('co-op independence & persistence', () => {
  /** P1 holds every Overhaul bit plus Iron Grit and Sky-Reef (overclocked); P2 holds a Rank-III capstone (bit 5) and Sovereign. */
  const P1_MASK = 0x1ff | (1 << 9) | (1 << 12);
  const P2_MASK = (1 << 5) | (1 << 14);

  function trophyWorld(): WorldState {
    const world = makeWorld({ mode: 'coop' });
    p1(world).upgradeMask = P1_MASK;
    p2(world).upgradeMask = P2_MASK;
    // Arms the Sovereign guard charges from the held bit: 0 for P1 (no Sovereign), 2 for P2 (Synergy Overclock).
    spawnBoss(world, 'boss_s10_crimson_sovereign', REGISTRY);
    return world;
  }

  it('bits are per pilot: each pilot resolves only their own boons and overclock', () => {
    const world = makeWorld({ mode: 'coop' });
    p1(world).upgradeMask = (1 << 9) | CAPSTONE_III;
    p2(world).upgradeMask = 1 << 14;
    expect(hasTrophyBoon(p1(world), 9)).toBe(true);
    expect(hasTrophyBoon(p1(world), 14)).toBe(false);
    expect(hasTrophyBoon(p2(world), 14)).toBe(true);
    expect(hasTrophyBoon(p2(world), 9)).toBe(false);
    expect(trophySynergyOverclock(p1(world))).toBe(true);
    expect(trophySynergyOverclock(p2(world))).toBe(false);
    expect(trophyBoonMagnitude(p2(world), 14, TROPHY_BOONS.trophy_sovereign)).toBe(1);
    expect([p1(world).trophyGuardUses, p2(world).trophyGuardUses]).toEqual([0, 0]);

    grantFullDismantleTrophies(world, REGISTRY, 'boss_s7_magma_behemoth');
    expect(p1(world).upgradeMask).toBe((1 << 9) | (1 << 11) | CAPSTONE_III);
    expect(p2(world).upgradeMask).toBe((1 << 14) | (1 << 11));
    expect(p1(world).upgradeMask & OVERHAUL_MASK).toBe(CAPSTONE_III);
    expect(p2(world).upgradeMask & OVERHAUL_MASK).toBe(0);
  });

  it('survives cloneWorldState and the JSON serialize -> deserialize round trip bit-identically (state hash)', () => {
    const world = trophyWorld();
    expect([p1(world).trophyGuardUses, p2(world).trophyGuardUses]).toEqual([0, 2]);
    const hash = computeStateHash(world);
    const clone = cloneWorldState(world);
    expect(computeStateHash(clone)).toBe(hash);
    expect(clone.players.map((p) => p.upgradeMask)).toEqual([P1_MASK, P2_MASK]);
    const data = serializeWorldState(world);
    const restored = deserializeWorldState(JSON.parse(JSON.stringify(data)) as unknown);
    expect(computeStateHash(restored)).toBe(hash);
    expect(restored.players.map((p) => p.upgradeMask)).toEqual([P1_MASK, P2_MASK]);
    expect(restored.players.map((p) => p.trophyGuardUses)).toEqual([0, 2]);
    expect(serializeWorldState(restored)).toEqual(data);
  });

  it('a RunCheckpointV4 (as gameController.buildCheckpoint writes it) decodes valid and resumes the trophy bits deterministically', () => {
    const init = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: REGISTRY, weapons: ['wpn_spread', 'wpn_spread'], mode: 'coop' });
    const world = createWorldFromV07Init(init, REGISTRY);
    world.timeline.takeoffTicksRemaining = 0;
    world.timeline.takeoffTotalTicks = 0;
    for (const p of world.players) p.iFrames = 0;
    p1(world).upgradeMask = P1_MASK;
    p2(world).upgradeMask = P2_MASK;
    spawnBoss(world, COLOSSUS, REGISTRY);
    dismantleBoss(world);
    expect([p1(world).upgradeMask, p2(world).upgradeMask]).toEqual([P1_MASK | (1 << 9), P2_MASK | (1 << 9)]);
    // A fresh fight is in progress at the checkpoint so the resumed segment runs live boss AI and fire.
    spawnBoss(world, COLOSSUS, REGISTRY);
    const record: RunCheckpointV4 = {
      schemaVersion: 4,
      ownerRunId: 'run_trophy',
      runId: 'run_trophy',
      savedAtIso: '2026-12-13T00:00:00.000Z',
      simSchemaVersion: V07_SIM_SCHEMA_VERSION,
      contentHash: REGISTRY.contentHash,
      paidThroughSector: world.timeline.sectorIndex,
      mode: world.mode,
      nextSectorId: 'sec_1_emerald_foothills',
      seed: init.runSeed,
      launchSpec: launchSpecFromWorldInit(init),
      worldSnapshot: serializeWorldState(world),
      inputLog: [],
      draftCommands: [],
      reachedBossIds: [...world.economy.bankedRewards.reachedBossIds],
      clearedBossIds: [...world.economy.bankedRewards.clearedBossIds],
      maxSectorIndex: world.rules.maxSectorIndex,
    };
    const decoded = decodeCheckpointV4(JSON.parse(JSON.stringify(record)) as unknown);
    expect(decoded.kind).toBe('valid');
    if (decoded.kind !== 'valid') return;
    const resumed = deserializeWorldState(decoded.checkpoint.worldSnapshot);
    const hash = computeStateHash(world);
    expect(computeStateHash(resumed)).toBe(hash);
    expect(resumed.players.map((p) => p.upgradeMask)).toEqual([P1_MASK | (1 << 9), P2_MASK | (1 << 9)]);
    expect(resumed.players.map((p) => p.upgradeMask & OVERHAUL_MASK)).toEqual([0x1ff, 1 << 5]);
    for (let t = 0; t < 120; t++) {
      stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, INPUT_BIT.FIRE, REGISTRY);
      stepWorld(resumed, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, INPUT_BIT.FIRE, REGISTRY);
    }
    expect(computeStateHash(resumed)).toBe(computeStateHash(world));
  });
});
