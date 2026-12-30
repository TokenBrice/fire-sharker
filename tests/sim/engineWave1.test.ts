/**
 * Wave 1A Engine Foundation Gates:
 *  - Multi-core & staged boss engine (2 cores + independent armorGroups, full dismantle,
 *    skipped phases, activeFromPhase dormant parts, simultaneous final part+core death,
 *    final-core kill on timeout tick, parts_destroyed phase trigger, Boss Practice phases,
 *    airborne hullContactBox deterministic post-shatter push-out at center & playfield edges,
 *    all 4 BossMotionDef variants, wired bombDamageCapSub & coreArmorMultBps)
 *  - Encounter-relative `elapsedTicks` spiral parity (both boss spirals and boss-add spirals)
 *  - True capsule beams (`beam` & `rail_line` in both enemy & boss emitters, midpoint hit,
 *    swept Afterburner dash crossing midpoint, graze cooldown & max 1 shatter per i-frame)
 *  - Shutter-bunker invulnerability, `medal_cache` 5-medal arc, ordnance `{speedFx, blastRadiusFx, minHitDamageSub}`
 *  - New movement paths (`rail`, `strafe_h`, `ace_loop`, `ace_ambush`, `sea_drift`)
 *  - Shielded airborne ramming (`2,500 SubHp`, `lastHitSource = 'ram'`, 0 Capacitor in 1P & 2P)
 *  - Campaign transitions & economy (v0.7 zero-Hangar cut-over): entity purge + canonical redeploy +
 *    combined post-boss Refit Bay per cleared stage, pure Score through ONE sortie multiplier
 *    (medal chain + graze momentum − shatter debt, Threat-capped; every former Salvage yield is Score),
 *    shared Extend cap (same-tick boss + medal edge case), D2 timeout redeploy vs S6 final-boss
 *    no-redeploy, D3 Drop-In `maxWeaponLevel = 3` + `kind: 'max'` + beacon recovery + surplus Score,
 *    D4 Drop-In reward rules (reachedBossIds only, Full Dismantle `+1` Module reroll), and the
 *    complete `rules.rewardsEnabled === false` zero-leak contract on banked rewards.
 *
 * v0.7 fixtures: every world launches through the canonical `createV07WorldInit` / `createWorldFromV07Init`
 * (weapon-bound aircraft, resolved per-pilot `combatStats`), hitbox reads go through `pilotHitboxRadiusFx(p)`
 * and the combat systems receive the live Overhaul context (`getLiveOverhaulContext`).
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import {
  type BossDef,
  type BossPartId,
  type CampaignSectorId,
  type ContentRegistry,
  type EnemyAttackDef,
  type EnemyDef,
  type EnemyPathKind,
  type SectorDef,
  type SectorId,
  type WeaponId,
} from '@content/types';
import {
  BEAM_GRAZE_COOLDOWN_TICKS,
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  CAPACITOR_TRICKLE_PER_TICK,
  FX_SCALE,
  MAX_EXTENDS_PER_SORTIE,
  PLAYFIELD_W_FX,
  PLAYER_MAX_X_FX,
  PLAYER_MAX_Y_FX,
  PLAYER_MIN_X_FX,
  PLAYER_MIN_Y_FX,
  RESCUE_BEACON_FAST_TICKS,
  RESCUE_BEACON_FULL_TICKS,
  SECTOR_CLEAR_GRACE_TICKS,
  BOSS_DEATH_HITSTOP_TICKS,
  pIconsRequiredForNextTier,
} from '@sim/constants';
import { ANGLE_DOWN, divTrunc, fxWithinRadius, scaleBps } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { pilotHitboxRadiusFx } from '@sim/state/pilotStats';
import {
  allocEnemy,
  allocEnemyBullet,
  allocHazard,
  allocPickup,
  allocPlayerShot,
  type EnemySlot,
  type PlayerShotSlot,
} from '@sim/state/pools';
import { INPUT_BIT, computeStateHash, type WorldState, type WorldRules } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, snapshotBossArmorAtTickStart, spawnBoss, stepBossAI } from '@sim/systems/boss';
import {
  getLiveOverhaulContext,
  stepBombsAndDeathbombs,
  stepCollisionsShatterAndBeacons,
  stepGrazeRing,
  stepPlayerDamageAndKills,
} from '@sim/systems/combat';
import { addScore, applyPowerIconToPilot, awardExtend, computeSortieMultiplierBps, spawnPickup } from '@sim/systems/economy';
import { spawnEnemyAttack, stepMotionAndEnemyAI } from '@sim/systems/enemies';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { threatRankDef } from '@sim/systems/threat';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init, pickRefitOfferForBot } from './bots/campaignBots';
import { SEC_2_TEST_FIXTURE_ID, TEST_CONTENT_REGISTRY, createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Shared fixtures & synthetic registry builders                       */
/* ------------------------------------------------------------------ */

interface WorldOpts {
  mode?: 'solo' | 'coop';
  /** P1 weapon-bound aircraft (defaults to the Cyan Shrike); P2 defaults to the same plane in co-op. */
  weaponId?: WeaponId;
  p2WeaponId?: WeaponId;
  rules?: Partial<WorldRules>;
  sectorId?: CampaignSectorId;
  registry?: ContentRegistry;
  startWeaponLevel?: 1 | 2 | 3 | 4;
}

/**
 * v0.7 world through the canonical launch path (`createV07WorldInit` → `createWorldFromV07Init`): one
 * weapon-bound aircraft per pilot with resolved `combatStats`, the sector timeline entered at segment 0.
 */
function makeWorld(opts: WorldOpts = {}): WorldState {
  const registry = opts.registry ?? CONTENT_REGISTRY;
  const mode = opts.mode ?? 'solo';
  const weaponId = opts.weaponId ?? 'wpn_spread';
  const init = createV07WorldInit({
    seed: 42,
    sectorId: opts.sectorId ?? 'sec_1_emerald_foothills',
    registry,
    weapons: [weaponId, mode === 'coop' ? (opts.p2WeaponId ?? weaponId) : null],
    mode,
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    rules: opts.rules,
  });
  const world = createWorldFromV07Init(init, registry);
  // Strip Core S1's takeoff rollout for synthetic unit tests that expect tick-0 live combat.
  if (world.timeline.takeoffTicksRemaining > 0) {
    world.timeline.takeoffTicksRemaining = 0;
    world.timeline.takeoffTotalTicks = 0;
    for (const p of world.players) {
      p.y = 76_800;
      p.prevY = 76_800;
      p.iFrames = 0;
    }
  }
  return world;
}

function registryWithBoss(bossDef: BossDef): ContentRegistry {
  return {
    ...CONTENT_REGISTRY,
    sectors: {
      ...CONTENT_REGISTRY.sectors,
      sec_1_emerald_foothills: {
        ...CONTENT_REGISTRY.sectors.sec_1_emerald_foothills,
        bossHpMultBps: 10_000,
      },
    } as ContentRegistry['sectors'],
    bosses: {
      ...CONTENT_REGISTRY.bosses,
      [bossDef.id]: bossDef,
    } as ContentRegistry['bosses'],
  };
}

function makeShotAt(
  world: WorldState,
  x: number,
  y: number,
  damageSub: number,
  overrides: Partial<PlayerShotSlot> = {},
): PlayerShotSlot {
  const idx = allocPlayerShot(world);
  const s = world.pools.playerShots[idx]!;
  s.pilot = 0;
  s.weaponId = 'wpn_beam';
  s.weaponLevel = 1;
  s.x = x;
  s.y = y;
  s.prevX = x;
  s.prevY = y;
  s.originX = x;
  s.originY = y;
  s.radiusFx = 256;
  s.damageSub = damageSub;
  s.maxAgeTicks = 10;
  s.rangeFx = 92_160;
  Object.assign(s, overrides);
  return s;
}

function activeBossSlots(world: WorldState): EnemySlot[] {
  const out: EnemySlot[] = [];
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const s = world.pools.enemies[i]!;
    if (s.active && s.bossPartId !== null) out.push(s);
  }
  return out;
}

/** Synthetic 2-core twin-hull boss with 2 independent armorGroups (S4 Twin-Hull archetype). */
function makeTwinCoreBoss(overrides: Partial<BossDef> = {}): BossDef {
  const base = CONTENT_REGISTRY.bosses.boss_s1_colossus;
  const part = (
    id: string,
    role: 'core' | 'turret' | 'hardpoint',
    armorGroup: number,
    maxHpSub: number,
    offsetXFx: number,
    offsetYFx: number,
    activeFromPhase?: number,
  ) => ({
    id: id as BossPartId,
    role,
    armorGroup,
    ...(activeFromPhase !== undefined ? { activeFromPhase } : {}),
    maxHpSub,
    armorBps: 0,
    hitboxRadiusFx: 3_072,
    offsetXFx,
    offsetYFx,
    contactDamageSub: 200,
    scoreReward: role === 'core' ? 0 : 40,
    capacitorValue: 20_000,
    attacks: [],
  });
  return {
    ...base,
    id: 'boss_s1_colossus',
    maxHpSub: 800_000,
    extendOnDefeat: true,
    motion: { kind: 'twin_orbit', amplitudeFx: 8_192, periodTicks: 256, separationFx: 4_096 },
    parts: [
      part('boss_s1_colossus_turret_fl', 'turret', 0, 50_000, -10_240, 2_048),
      part('boss_s1_colossus_turret_rl', 'turret', 0, 50_000, -10_240, -2_048),
      part('boss_s1_colossus_turret_fr', 'turret', 1, 50_000, 10_240, 2_048),
      part('boss_s1_colossus_turret_rr', 'turret', 1, 50_000, 10_240, -2_048),
      part('boss_s1_colossus_core', 'core', 0, 400_000, -6_144, 0),
      part('boss_s4_core_r', 'core', 1, 400_000, 6_144, 0),
    ],
    phases: [
      {
        hpThresholdBps: 10_000,
        coreAttacks: [],
        activePartIds: [
          'boss_s1_colossus_turret_fl',
          'boss_s1_colossus_turret_rl',
          'boss_s1_colossus_turret_fr',
          'boss_s1_colossus_turret_rr',
        ],
        spawnEvents: [],
      },
    ],
    ...overrides,
  };
}

/** Synthetic airborne 3-stage `parts_destroyed` boss (S6 Otakebi archetype). */
function makeAirborneStagedBoss(overrides: Partial<BossDef> = {}): BossDef {
  const base = CONTENT_REGISTRY.bosses.boss_s1_colossus;
  const part = (
    id: string,
    role: 'core' | 'turret' | 'hardpoint',
    activeFromPhase: number,
    maxHpSub: number,
    offsetXFx: number,
    offsetYFx: number,
  ) => ({
    id: id as BossPartId,
    role,
    armorGroup: 0,
    activeFromPhase,
    maxHpSub,
    armorBps: 0,
    hitboxRadiusFx: 3_072,
    offsetXFx,
    offsetYFx,
    contactDamageSub: 300,
    scoreReward: role === 'core' ? 0 : 40,
    capacitorValue: 20_000,
    attacks: [],
  });
  return {
    ...base,
    id: 'boss_s1_colossus',
    layer: 'air',
    pointBlankHazard: null,
    phaseTrigger: 'parts_destroyed',
    hullContactBox: { halfW: 12_288, halfH: 6_144 }, // 48x24 px half-extents
    motion: {
      kind: 'waypoints',
      speedFx: 512,
      points: [
        { xFx: 20_480, yFx: 23_040, dwellTicks: 10 },
        { xFx: 48_640, yFx: 28_160, dwellTicks: 10 },
      ],
    },
    parts: [
      part('boss_s1_colossus_turret_fl', 'hardpoint', 0, 40_000, -10_240, 2_048),
      part('boss_s1_colossus_turret_fr', 'hardpoint', 0, 40_000, 10_240, 2_048),
      part('boss_s1_colossus_turret_rl', 'hardpoint', 1, 50_000, -6_144, 0),
      part('boss_s1_colossus_turret_rr', 'hardpoint', 1, 50_000, 6_144, 0),
      part('boss_s1_colossus_core', 'core', 2, 200_000, 0, 0),
    ],
    phases: [
      {
        hpThresholdBps: 10_000,
        coreAttacks: [],
        activePartIds: ['boss_s1_colossus_turret_fl', 'boss_s1_colossus_turret_fr'],
        spawnEvents: [],
      },
      {
        hpThresholdBps: 6_500,
        coreAttacks: [],
        activePartIds: ['boss_s1_colossus_turret_rl', 'boss_s1_colossus_turret_rr'],
        spawnEvents: [],
      },
      {
        hpThresholdBps: 3_000,
        coreAttacks: [],
        activePartIds: ['boss_s1_colossus_core'],
        spawnEvents: [],
      },
    ],
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* 1. Multi-Core & Staged Boss Engine                                  */
/* ------------------------------------------------------------------ */

describe('WT1A multi-core & staged boss engine', () => {
  it('supports 2 independent cores + armorGroups, never counts 2nd core as hardpoint, and requires ALL cores dead for defeat', () => {
    const bossDef = makeTwinCoreBoss();
    const reg = registryWithBoss(bossDef);
    const world = makeWorld();
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;

    expect(world.boss.coreUids).toHaveLength(2);
    expect(world.boss.totalHardpoints).toBe(4);
    expect(world.boss.coreMaxHpSub).toBe(800_000);
    expect(world.boss.coreHpSub).toBe(800_000);

    const cores = activeBossSlots(world).filter((s) => isBossCoreUid(world.boss, s.uid));
    const coreL = cores.find((c) => c.stateParam === 0)!;
    const coreR = cores.find((c) => c.stateParam === 1)!;
    const group0Turrets = activeBossSlots(world).filter((s) => !isBossCoreUid(world.boss, s.uid) && s.stateParam === 0);
    const group1Turrets = activeBossSlots(world).filter((s) => !isBossCoreUid(world.boss, s.uid) && s.stateParam === 1);
    expect(group0Turrets).toHaveLength(2);
    expect(group1Turrets).toHaveLength(2);

    // Destroy ONLY group 0 turrets -> coreL unarmored (100% dmg), coreR STILL armored (25% dmg)!
    for (const t of group0Turrets) t.hpSub = 0;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    expect(world.boss.destroyedHardpoints).toBe(2);
    expect(getEvents(world.events).some((e) => e.type === 'boss_armor_broken' && e.value === 0)).toBe(true);

    snapshotBossArmorAtTickStart(world);
    expect(world.boss.aliveHardpointsAtTickStart).toBe(2);
    expect(coreL.coreArmoredAtTickStart).toBe(false);
    expect(coreR.coreArmoredAtTickStart).toBe(true);
    expect(coreL.shutterOpen).toBe(true);
    expect(coreR.shutterOpen).toBe(true);

    makeShotAt(world, coreL.x, coreL.y, 1_000);
    makeShotAt(world, coreR.x, coreR.y, 1_000);
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    expect(coreL.hpSub).toBe(400_000 - 1_000);
    expect(coreR.hpSub).toBe(400_000 - 250);

    // Kill coreL while coreR lives: boss NOT defeated, destroyedHardpoints stays 2 (coreL is NEVER a hardpoint).
    coreL.hpSub = 0;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    settleBossOutcome(world, reg);
    expect(coreL.active).toBe(false);
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.active).toBe(true);
    expect(world.boss.destroyedHardpoints).toBe(2);
    expect(world.boss.coreUid).toBe(coreR.uid);
    expect(world.boss.coreHpSub).toBe(coreR.hpSub);

    // Destroy group 1 turrets and kill coreR on the same tick -> defeated + fullDismantled!
    for (const t of group1Turrets) t.hpSub = 0;
    coreR.hpSub = 0;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    settleBossOutcome(world, reg);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.boss.destroyedHardpoints).toBe(4);
    expect(world.economy.extendsAwarded).toBe(1); // extendOnDefeat: true
  });

  it('wires bossDef.bombDamageCapSub & coreArmorMultBps spending ONE shared bomb budget across all parts', () => {
    const bossDef = makeTwinCoreBoss({
      bombDamageCapSub: 40_000 as 60000,
      coreArmorMultBps: 5_000 as 2500,
    });
    const reg = registryWithBoss(bossDef);
    const world = makeWorld();
    spawnBoss(world, bossDef.id, reg);
    // `spawnBoss` wires the shared Smart Bomb budget from the boss def (stage 10_000 bps, never Threat / co-op scaled).
    expect(world.boss.bombDamageCapSub).toBe(40_000);

    // Destroy group 0 turrets so coreL is unarmored (50% off for coreR only) and give group 1 turrets 5k each.
    const group0Turrets = activeBossSlots(world).filter((s) => !isBossCoreUid(world.boss, s.uid) && s.stateParam === 0);
    const group1Turrets = activeBossSlots(world).filter((s) => !isBossCoreUid(world.boss, s.uid) && s.stateParam === 1);
    for (const t of group0Turrets) t.hpSub = 0;
    for (const t of group1Turrets) t.hpSub = 5_000;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));

    const cores = activeBossSlots(world).filter((s) => isBossCoreUid(world.boss, s.uid));
    const coreL = cores.find((c) => c.stateParam === 0)!;
    const coreR = cores.find((c) => c.stateParam === 1)!;
    coreL.hpSub = 10_000; // unarmored coreL takes 10k and dies; remaining 20k budget hits armored coreR at 50% = 10k!

    snapshotBossArmorAtTickStart(world);
    const p1 = world.players[0];
    p1.bombs = 1;
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], reg);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], reg);

    // Shared budget = BossRuntimeState.bombDamageCapSub = 40_000 (one detonation, 240t boss bomb CD):
    //  - 2 x 5_000 = 10_000 to group 1 turrets (30_000 left)
    //  - 10_000 to unarmored coreL (20_000 left)
    //  - 50% of 20_000 = 10_000 to armored coreR (0 left)
    expect(coreL.hpSub).toBe(0);
    expect(coreR.hpSub).toBe(400_000 - 10_000);
  });

  it('activates activeFromPhase staged parts once on skipped phases and handles dormant parts on early core kill', () => {
    const base = CONTENT_REGISTRY.bosses.boss_s1_colossus;
    const stagedBoss: BossDef = {
      ...base,
      parts: [
        { ...base.parts[0]!, activeFromPhase: 0, maxHpSub: 20_000 },
        { ...base.parts[1]!, activeFromPhase: 1, maxHpSub: 20_000 },
        { ...base.parts[4]!, activeFromPhase: 0, maxHpSub: 200_000 },
      ],
      phases: [
        { hpThresholdBps: 10_000, coreAttacks: [], activePartIds: [base.parts[0]!.id], spawnEvents: [] },
        { hpThresholdBps: 6_500, coreAttacks: [], activePartIds: [base.parts[0]!.id, base.parts[1]!.id], spawnEvents: [] },
        { hpThresholdBps: 3_000, coreAttacks: [], activePartIds: [base.parts[0]!.id, base.parts[1]!.id], spawnEvents: [] },
      ],
    };
    const reg = registryWithBoss(stagedBoss);

    // Case A: dormant Ph1 part NEVER spawned — destroying all spawned Ph0 hardpoints + core => a kill, but no Full Dismantle (OD-05).
    const earlyKill = makeWorld();
    spawnBoss(earlyKill, stagedBoss.id, reg);
    earlyKill.boss.entryRemainingTicks = 0;
    expect(earlyKill.boss.totalHardpoints).toBe(1);
    expect(activeBossSlots(earlyKill)).toHaveLength(2); // turret_fl + core only (turret_fr dormant)
    for (const s of activeBossSlots(earlyKill)) s.hpSub = 0;
    stepPlayerDamageAndKills(earlyKill, reg, getLiveOverhaulContext(earlyKill, reg));
    settleBossOutcome(earlyKill, reg);
    expect(earlyKill.boss.defeated).toBe(true);
    expect(earlyKill.boss.fullDismantled).toBe(false);
    expect(earlyKill.economy.fullDismantles).toBe(0);

    // Case B: skipped phase (Ph0 -> Ph2 directly) spawns Ph1 staged part ONCE and requires it for dismantle.
    const skipped = makeWorld();
    spawnBoss(skipped, stagedBoss.id, reg);
    skipped.boss.entryRemainingTicks = 0;
    stepBossAI(skipped, reg);
    expect(skipped.boss.phaseIndex).toBe(0);
    expect(skipped.boss.totalHardpoints).toBe(1);

    // Destroy Ph0 turret and jump core straight to 20% HP (Ph2, skipping Ph1).
    const ph0Turret = activeBossSlots(skipped).find((s) => !isBossCoreUid(skipped.boss, s.uid))!;
    const core = activeBossSlots(skipped).find((s) => isBossCoreUid(skipped.boss, s.uid))!;
    ph0Turret.hpSub = 0;
    stepPlayerDamageAndKills(skipped, reg, getLiveOverhaulContext(skipped, reg));
    core.hpSub = 40_000;
    stepBossAI(skipped, reg);
    expect(skipped.boss.phaseIndex).toBe(2);
    expect(skipped.boss.totalHardpoints).toBe(2);
    const ph1Turret = activeBossSlots(skipped).find((s) => s.bossPartId === base.parts[1]!.id);
    expect(ph1Turret).toBeDefined();

    // Snapshot armor counts newly spawned active Ph1 part -> core is re-armored (shutterOpen stays true)!
    snapshotBossArmorAtTickStart(skipped);
    expect(core.coreArmoredAtTickStart).toBe(true);
    expect(core.shutterOpen).toBe(true);

    // Destroy Ph1 turret; subsequent AI ticks must NEVER re-spawn it.
    ph1Turret!.hpSub = 0;
    stepPlayerDamageAndKills(skipped, reg, getLiveOverhaulContext(skipped, reg));
    stepBossAI(skipped, reg);
    expect(activeBossSlots(skipped).filter((s) => s.bossPartId === base.parts[1]!.id)).toHaveLength(0);
    expect(skipped.boss.totalHardpoints).toBe(2);

    // Final core kill on exact timeout tick wins over timeout AND awards fullDismantled.
    skipped.boss.elapsedTicks = stagedBoss.timeoutTicks - 1;
    core.hpSub = 0;
    settleBossOutcome(skipped, reg);
    expect(skipped.boss.defeated).toBe(true);
    expect(skipped.boss.timedOut).toBe(false);
    expect(skipped.boss.fullDismantled).toBe(true);
  });

  it('advances phaseTrigger: parts_destroyed (Ph1 -> Ph2 -> Ph3 Core unfold) and supports Boss Practice Phase 2/3', () => {
    const bossDef = makeAirborneStagedBoss();
    const reg = registryWithBoss(bossDef);
    const world = makeWorld();
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;

    // Phase 0: 2 outer wing hardpoints alive, Core dormant (must NOT falsely trigger defeat!).
    expect(world.boss.phaseIndex).toBe(0);
    expect(world.boss.coreUids).toHaveLength(0);
    expect(world.boss.coreHpSub).toBe(200_000);
    expect(world.boss.totalHardpoints).toBe(2);
    settleBossOutcome(world, reg);
    expect(world.boss.defeated).toBe(false);
    expect(world.boss.active).toBe(true);

    // Destroy Ph0 pods -> Step 5 advances 0 -> 1 and spawns Ph1 pylons.
    for (const s of activeBossSlots(world)) s.hpSub = 0;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    stepBossAI(world, reg);
    expect(world.boss.phaseIndex).toBe(1);
    expect(world.boss.totalHardpoints).toBe(4);
    expect(world.boss.coreUids).toHaveLength(0);
    expect(getEvents(world.events).some((e) => e.type === 'boss_phase_shift' && e.value === 1)).toBe(true);

    // Destroy Ph1 pylons -> Step 5 advances 1 -> 2 and spawns exposed Core!
    for (const s of activeBossSlots(world)) s.hpSub = 0;
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    stepBossAI(world, reg);
    expect(world.boss.phaseIndex).toBe(2);
    expect(world.boss.coreUids).toHaveLength(1);
    snapshotBossArmorAtTickStart(world);
    const core = activeBossSlots(world).find((s) => isBossCoreUid(world.boss, s.uid))!;
    expect(core.shutterOpen).toBe(true);

    // Destroy Core -> fullDismantled victory!
    core.hpSub = 0;
    settleBossOutcome(world, reg);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.fullDismantled).toBe(true);

    // Boss Practice Phase 3 starts directly on the Core without spawning Ph0/Ph1 pods.
    const practice = makeWorld({
      rules: { runKind: 'boss_practice', practicePhase: 3, rewardsEnabled: false, fullClearEligible: false },
    });
    spawnBoss(practice, bossDef.id, reg);
    expect(practice.boss.phaseIndex).toBe(2);
    expect(practice.boss.coreUids).toHaveLength(1);
    expect(activeBossSlots(practice)).toHaveLength(1);
  });

  it('airborne boss hullContactBox has null thermal flak and deterministic post-shatter push-out at exact center & playfield edges', () => {
    const bossDef = makeAirborneStagedBoss();
    const reg = registryWithBoss(bossDef);
    const world = makeWorld({ weaponId: 'wpn_flame' });
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;
    world.boss.x = divTrunc(PLAYFIELD_W_FX, 2);
    world.boss.y = 25_600;

    // Null pointBlankHazard: camping on boss spawns zero thermal_aura / flak orbs.
    const p1 = world.players[0];
    p1.x = world.boss.x;
    p1.y = world.boss.y;
    for (let t = 0; t < 60; t++) stepBossAI(world, reg);
    expect(world.boss.hazardState).toBe('idle');
    expect(world.pools.hazards.some((h) => h.active && h.kind === 'thermal_aura')).toBe(false);

    // Exact-center overlap: shatters shield and pushes cleanly outside hullContactBox.
    const box = bossDef.hullContactBox!;
    const hitR = pilotHitboxRadiusFx(p1);
    expect(hitR).toBe(CONTENT_REGISTRY.weaponPlanes.wpn_flame.hitboxRadiusFx);
    p1.x = world.boss.x;
    p1.y = world.boss.y;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.shieldCharges = 2;
    p1.iFrames = 0;
    stepCollisionsShatterAndBeacons(world, reg);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.x).toBeGreaterThanOrEqual(PLAYER_MIN_X_FX);
    expect(p1.x).toBeLessThanOrEqual(PLAYER_MAX_X_FX);
    expect(p1.y).toBeGreaterThanOrEqual(PLAYER_MIN_Y_FX);
    expect(p1.y).toBeLessThanOrEqual(PLAYER_MAX_Y_FX);
    const outsideCenter =
      p1.y > world.boss.y + box.halfH + hitR ||
      p1.y < world.boss.y - box.halfH - hitR ||
      p1.x > world.boss.x + box.halfW + hitR ||
      p1.x < world.boss.x - box.halfW - hitR;
    expect(outsideCenter).toBe(true);

    // Playfield-edge overlap (boss pinned at left + bottom corner): push-out stays inside playfield & outside box!
    world.boss.x = PLAYER_MIN_X_FX;
    world.boss.y = PLAYER_MAX_Y_FX;
    p1.x = PLAYER_MIN_X_FX;
    p1.y = PLAYER_MAX_Y_FX;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.iFrames = 0;
    p1.shieldCharges = 2;
    p1.shatterWindowTicks = [-60_000, -60_000];
    stepCollisionsShatterAndBeacons(world, reg);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.x).toBeGreaterThanOrEqual(PLAYER_MIN_X_FX);
    expect(p1.x).toBeLessThanOrEqual(PLAYER_MAX_X_FX);
    expect(p1.y).toBeGreaterThanOrEqual(PLAYER_MIN_Y_FX);
    expect(p1.y).toBeLessThanOrEqual(PLAYER_MAX_Y_FX);
    const outsideCorner = p1.y < world.boss.y - box.halfH - hitR || p1.x > world.boss.x + box.halfW + hitR;
    expect(outsideCorner).toBe(true);
  });

  it('supports all BossMotionDef variants (patrol_sine, rail_traverse, twin_orbit, waypoints)', () => {
    const base = CONTENT_REGISTRY.bosses.boss_s1_colossus;

    // patrol_sine with verticalAmpFx (velocity-bounded slew <= 384 fx/t reaches hoverYFx + 2_048 cleanly)
    const sineBoss: BossDef = {
      ...base,
      motion: { kind: 'patrol_sine', amplitudeFx: 10_240, periodTicks: 256, verticalAmpFx: 2_048 },
    };
    const sineReg = registryWithBoss(sineBoss);
    const wSine = makeWorld();
    spawnBoss(wSine, sineBoss.id, sineReg);
    wSine.boss.entryRemainingTicks = 0;
    wSine.boss.y = sineBoss.hoverYFx;
    wSine.boss.elapsedTicks = 32; // angle=128 (45 deg), 2*angle=256 (90 deg -> vertical sin = 1)
    for (let t = 0; t < 32; t++) {
      stepBossAI(wSine, sineReg);
    }
    expect(wSine.boss.x).toBeGreaterThan(divTrunc(PLAYFIELD_W_FX, 2));
    expect(wSine.boss.y).toBe(sineBoss.hoverYFx + 2_048);

    // rail_traverse: center 34_560 -> track 0 (15_360) in 50t at velocity-bounded 384 fx/t, dwell 5t, then advance toward track 1 (53_760).
    const railBoss: BossDef = {
      ...base,
      motion: { kind: 'rail_traverse', trackXsFx: [15_360, 53_760], speedFx: 384, dwellTicks: 5 },
    };
    const railReg = registryWithBoss(railBoss);
    const wRail = makeWorld();
    spawnBoss(wRail, railBoss.id, railReg);
    wRail.boss.entryRemainingTicks = 0;
    for (let t = 0; t < 50; t++) stepBossAI(wRail, railReg);
    expect(wRail.boss.x).toBe(15_360);
    expect(wRail.boss.motionState.dwellTicks).toBe(5);
    for (let t = 0; t < 5; t++) stepBossAI(wRail, railReg);
    expect(wRail.boss.x).toBe(15_360);
    expect(wRail.boss.motionState.waypointIndex).toBe(1);
    for (let t = 0; t < 16; t++) stepBossAI(wRail, railReg);
    expect(wRail.boss.x).toBe(15_360 + 16 * 384);

    // waypoints: arrives at wp0, dwells 10t, then advances toward wp1 (velocity-bounded <= 384 fx/t).
    const wpBoss = makeAirborneStagedBoss();
    const wpReg = registryWithBoss(wpBoss);
    const wWp = makeWorld();
    spawnBoss(wWp, wpBoss.id, wpReg);
    wWp.boss.entryRemainingTicks = 0;
    wWp.boss.y = wpBoss.hoverYFx;
    for (let t = 0; t < 45; t++) stepBossAI(wWp, wpReg);
    expect(wWp.boss.x).toBe(20_480);
    expect(wWp.boss.y).toBe(23_040);
    for (let t = 0; t < 15; t++) stepBossAI(wWp, wpReg);
    expect(wWp.boss.motionState.waypointIndex).toBe(1);
    expect(wWp.boss.x).toBeGreaterThan(20_480);

    // twin_orbit (counter-phase armorGroup parts modulate around center)
    const twinBoss = makeTwinCoreBoss();
    const twinReg = registryWithBoss(twinBoss);
    const wTwin = makeWorld();
    spawnBoss(wTwin, twinBoss.id, twinReg);
    wTwin.boss.entryRemainingTicks = 0;
    wTwin.boss.y = twinBoss.hoverYFx;
    for (let t = 0; t < 64; t++) stepBossAI(wTwin, twinReg); // quarter period => sin = 1
    const cores = activeBossSlots(wTwin).filter((s) => isBossCoreUid(wTwin.boss, s.uid));
    const coreL = cores.find((c) => c.stateParam === 0)!;
    const coreR = cores.find((c) => c.stateParam === 1)!;
    // Separation widens beyond base offset (-6_144 vs +6_144 => 12_288) by +4_096 at sin=1.
    expect(coreR.x - coreL.x).toBeGreaterThan(12_288);
  });

  it('produces bit-identical spiral angles for both boss spirals and boss-add spirals regardless of world.tick (Boss Practice parity)', () => {
    const spiralAttack: EnemyAttackDef = {
      pattern: 'spiral',
      cooldownTicks: 10,
      firstShotDelayTicks: 1,
      rangeFx: 92_160,
      bulletShape: 'orb',
      bulletDamageSub: 100,
      bulletSpeedFx: 410,
      bulletCount: 4,
      spreadAng: 256,
      bulletRadiusFx: 512,
      grazeEligible: true,
    };
    const spiralBoss: BossDef = {
      ...CONTENT_REGISTRY.bosses.boss_s1_colossus,
      phases: [
        { hpThresholdBps: 10_000, coreAttacks: [spiralAttack], activePartIds: [], spawnEvents: [] },
      ],
    };
    const reg = registryWithBoss(spiralBoss);

    const runAtWorldTick = (startTick: number): { bossAngles: number[]; addAngles: number[] } => {
      const w = makeWorld();
      w.tick = startTick;
      spawnBoss(w, spiralBoss.id, reg);
      w.boss.entryRemainingTicks = 0;
      w.boss.elapsedTicks = 37;
      stepBossAI(w, reg);
      const bossAngles = w.pools.enemyBullets.filter((b) => b.active).map((b) => b.angleAng);
      for (const b of w.pools.enemyBullets) b.active = false;
      // Also fire a boss-add spiral at the exact same encounter elapsedTicks.
      spawnEnemyAttack(w, 999, w.boss.x, w.boss.y, spiralAttack, false, reg, true);
      const addAngles = w.pools.enemyBullets.filter((b) => b.active).map((b) => b.angleAng);
      return { bossAngles, addAngles };
    };

    const practice = runAtWorldTick(10);
    const campaign = runAtWorldTick(5_432);
    expect(practice.bossAngles).toHaveLength(4);
    expect(practice.addAngles).toHaveLength(4);
    expect(practice.bossAngles).toEqual(campaign.bossAngles);
    expect(practice.addAngles).toEqual(campaign.addAngles);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Capsule Beams, Shutter-Bunkers, Medal Cache, Ordnance & Paths    */
/* ------------------------------------------------------------------ */

describe('WT1A capsule beams, shutters, ordnance, medal_cache & new paths', () => {
  it('emits true capsule beams in both enemy and boss emitters, tests midpoint hit + swept dash crossing, and enforces 30t graze cooldown + max 1 shatter per i-frame', () => {
    const beamAttack = {
      pattern: 'rail_line',
      cooldownTicks: 60,
      firstShotDelayTicks: 1,
      rangeFx: 40_960,
      bulletShape: 'needle',
      bulletDamageSub: 100,
      bulletSpeedFx: 0,
      bulletCount: 1,
      spreadAng: 0,
      bulletRadiusFx: 512,
      grazeEligible: true,
      beamLengthFx: 40_960, // 160 px straight down
      telegraphTicks: 5,
    } as unknown as EnemyAttackDef;

    // Normal enemy emitter
    const wEnemy = makeWorld();
    const p1 = wEnemy.players[0];
    p1.x = 34_560;
    p1.y = 30_000;
    spawnEnemyAttack(wEnemy, 50, 34_560, 10_000, beamAttack, false, CONTENT_REGISTRY);
    const eBeam = wEnemy.pools.enemyBullets.find((b) => b.active)!;
    expect(eBeam.isBeam).toBe(true);
    expect(eBeam.lengthFx).toBe(40_960);
    expect(eBeam.telegraphTicks).toBe(5);
    expect(eBeam.logicalBeamId).toBeGreaterThan(0);

    // Boss emitter
    const beamBoss: BossDef = {
      ...CONTENT_REGISTRY.bosses.boss_s1_colossus,
      phases: [{ hpThresholdBps: 10_000, coreAttacks: [beamAttack], activePartIds: [], spawnEvents: [] }],
    };
    const bReg = registryWithBoss(beamBoss);
    const wBoss = makeWorld();
    spawnBoss(wBoss, beamBoss.id, bReg);
    wBoss.boss.entryRemainingTicks = 0;
    stepBossAI(wBoss, bReg);
    const bBeam = wBoss.pools.enemyBullets.find((b) => b.active)!;
    expect(bBeam.isBeam).toBe(true);
    expect(bBeam.lengthFx).toBe(40_960);
    expect(bBeam.telegraphTicks).toBe(5);
    expect(bBeam.logicalBeamId).toBeGreaterThan(0);

    // While telegraphTicks > 0: 0 hit and 0 graze even right on midpoint.
    p1.shieldCharges = 2;
    p1.iFrames = 0;
    stepCollisionsShatterAndBeacons(wEnemy, CONTENT_REGISTRY);
    stepGrazeRing(wEnemy, CONTENT_REGISTRY);
    expect(p1.shieldCharges).toBe(2);
    expect(p1.stats.grazes).toBe(0);

    // Activate beam (telegraphTicks = 0) and graze along its midpoint (20_000 fx below origin!).
    eBeam.telegraphTicks = 0;
    p1.x = 34_560 + 2_560; // 10 px from midpoint (outside hitbox, inside 16 px graze ring)
    p1.y = 30_000; // midpoint of [10_000 .. 50_960]
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    stepGrazeRing(wEnemy, CONTENT_REGISTRY);
    expect(p1.stats.grazes).toBe(1);
    wEnemy.tick += BEAM_GRAZE_COOLDOWN_TICKS - 1;
    stepGrazeRing(wEnemy, CONTENT_REGISTRY);
    expect(p1.stats.grazes).toBe(1);
    wEnemy.tick += 1;
    stepGrazeRing(wEnemy, CONTENT_REGISTRY);
    expect(p1.stats.grazes).toBe(2);

    // Swept Afterburner dash crossing the beam midpoint horizontally catches the beam (zero tunneling!).
    p1.prevX = 34_560 - 4_096;
    p1.prevY = 30_000;
    p1.x = 34_560 + 4_096;
    p1.y = 30_000;
    p1.dashTicksRemaining = 5;
    p1.iFrames = 0;
    p1.shieldCharges = 2;
    stepCollisionsShatterAndBeacons(wEnemy, CONTENT_REGISTRY);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.stats.shatters).toBe(1);
    expect(eBeam.active).toBe(true); // sustained beam persists

    // Sitting inside beam during i-frames causes max 1 shatter per i-frame window.
    p1.x = 34_560;
    p1.y = 30_000;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.dashTicksRemaining = 0;
    stepCollisionsShatterAndBeacons(wEnemy, CONTENT_REGISTRY);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.stats.shatters).toBe(1);
  });

  it('drives EnemySlot.shutterOpen via EnemyDef.shutter and keeps closed bunkers invulnerable', () => {
    const shutterEnemy = {
      ...CONTENT_REGISTRY.enemies.enemy_shutter_bunker,
      shutter: { openTicks: 10, closedTicks: 5 },
    } as EnemyDef;
    const reg: ContentRegistry = {
      ...CONTENT_REGISTRY,
      enemies: { ...CONTENT_REGISTRY.enemies, enemy_shutter_bunker: shutterEnemy },
    };
    const world = makeWorld();
    spawnEnemyFromEvent(
      world,
      {
        atTick: 0,
        enemyId: 'enemy_shutter_bunker',
        count: 1,
        spacingTicks: 0,
        xFracBps: 5_000,
        xStepBps: 0,
        entryOffsetFx: 0,
        hpScaleBps: 10_000,
        path: 'scroll_ground',
      },
      0,
      reg,
    );
    const bunker = world.pools.enemies.find((e) => e.active)!;
    bunker.y = 20_000;
    expect(bunker.shutterOpen).toBe(false);
    expect(bunker.stateParam).toBe(5);

    // Closed bunker deflects shots with 0 damage + armored hit event and ignores Smart Bombs.
    const startHp = bunker.hpSub;
    makeShotAt(world, bunker.x, bunker.y, 5_000);
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    expect(bunker.hpSub).toBe(startHp);
    expect(getEvents(world.events).some((e) => e.type === 'enemy_hit' && e.armored)).toBe(true);

    world.players[0].bombs = 1;
    stepBombsAndDeathbombs(world, [INPUT_BIT.BOMB, 0], [INPUT_BIT.BOMB, 0], reg);
    stepBombsAndDeathbombs(world, [0, 0], [0, 0], reg);
    expect(bunker.hpSub).toBe(startHp);

    // Advance 5 ticks -> shutter opens!
    for (let t = 0; t < 5; t++) stepMotionAndEnemyAI(world, reg, getLiveOverhaulContext(world, reg));
    expect(bunker.shutterOpen).toBe(true);
    makeShotAt(world, bunker.x, bunker.y, 5_000);
    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    expect(bunker.hpSub).toBeLessThan(startHp);
  });

  it('wires medal_cache 5-medal arc and DestructibleOrdnanceDef.{speedFx, minHitDamageSub, blastRadiusFx}', () => {
    const world = makeWorld();
    const idx = allocEnemy(world);
    const e = world.pools.enemies[idx]!;
    e.x = divTrunc(PLAYFIELD_W_FX, 2);
    e.y = 30_000;
    e.hpSub = 0;
    e.maxHpSub = 1_000;
    e.guaranteedDrop = 'medal_cache';
    stepPlayerDamageAndKills(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
    const medals = world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal');
    expect(medals).toHaveLength(5);
    expect(new Set(medals.map((m) => m.x)).size).toBe(5);

    // Ordnance speedFx: missile uses ORDNANCE.missile.speedFx (480) instead of attack.bulletSpeedFx (410).
    const wOrd = makeWorld();
    const p1 = wOrd.players[0];
    p1.x = 34_560;
    p1.y = 60_000;
    spawnEnemyAttack(
      wOrd,
      10,
      34_560,
      20_000,
      CONTENT_REGISTRY.enemies.enemy_missile_corvette.attacks[0]!,
      false,
      CONTENT_REGISTRY,
    );
    const missile = wOrd.pools.enemyBullets.find((b) => b.active)!;
    expect(missile.ordnanceKind).toBe('missile');
    expect(missile.vy).toBe(CONTENT_REGISTRY.ordnance.missile!.speedFx);

    // Ordnance minHitDamageSub: sub-threshold (50 < 100) deals 0; >= 100 deals damage.
    const mineIdx = allocEnemyBullet(wOrd);
    const mine = wOrd.pools.enemyBullets[mineIdx]!;
    mine.x = 20_000;
    mine.y = 20_000;
    mine.radiusFx = 1_024;
    mine.ordnanceKind = 'mine';
    mine.hpSub = 2_500;
    mine.maxHpSub = 2_500;
    mine.maxAgeTicks = 100;
    makeShotAt(wOrd, mine.x, mine.y, 50, { ordnanceBreaker: true });
    stepPlayerDamageAndKills(wOrd, CONTENT_REGISTRY, getLiveOverhaulContext(wOrd, CONTENT_REGISTRY));
    expect(mine.hpSub).toBe(2_500);
    makeShotAt(wOrd, mine.x, mine.y, 150, { ordnanceBreaker: true });
    stepPlayerDamageAndKills(wOrd, CONTENT_REGISTRY, getLiveOverhaulContext(wOrd, CONTENT_REGISTRY));
    expect(mine.hpSub).toBe(2_350);

    // Ordnance blastRadiusFx: mine expiring on-screen blasts a pilot within 16 px (4_096 fx).
    p1.x = mine.x + 3_072; // 12 px away (outside 4 px mine body, inside 16 px blastRadiusFx!)
    p1.y = mine.y;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.shieldCharges = 1;
    p1.iFrames = 0;
    mine.ageTicks = mine.maxAgeTicks;
    stepCollisionsShatterAndBeacons(wOrd, CONTENT_REGISTRY);
    expect(mine.active).toBe(false);
    expect(p1.shieldCharges).toBe(0);
    expect(p1.stats.shatters).toBe(1);
  });

  it('steps all 5 new movement paths (rail, strafe_h, ace_loop, ace_ambush, sea_drift) deterministically', () => {
    const paths = ['rail', 'strafe_h', 'ace_loop', 'ace_ambush', 'sea_drift'] as const;
    for (const path of paths) {
      const world = makeWorld();
      spawnEnemyFromEvent(
        world,
        {
          atTick: 0,
          enemyId: path === 'rail' || path === 'sea_drift' ? 'enemy_light_tank' : 'enemy_scout_fighter',
          count: 1,
          spacingTicks: 0,
          xFracBps: 3_000,
          xStepBps: 0,
          entryOffsetFx: 0,
          hpScaleBps: 10_000,
          path: path as unknown as EnemyPathKind,
        },
        0,
        CONTENT_REGISTRY,
      );
      const e = world.pools.enemies.find((s) => s.active)!;
      const startX = e.x;
      const startY = e.y;
      for (let t = 0; t < 80; t++) stepMotionAndEnemyAI(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
      expect(e.y, `${path} advanced Y`).not.toBe(startY);
      if (path === 'rail') expect(e.x).toBe(startX);
      else expect(e.x, `${path} modulated X`).not.toBe(startX);
      expect(e.layer === 'ground' || e.layer === 'air').toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Shielded Airborne Ramming (1P & 2P, 0 Capacitor)                 */
/* ------------------------------------------------------------------ */

describe('WT1A shielded airborne ramming', () => {
  it('deals 2,500 SubHp, pushes light airborne craft, marks lastHitSource = ram, and credits 0 Capacitor in both 1P and 2P', () => {
    for (const mode of ['solo', 'coop'] as const) {
      const world = makeWorld({ mode, weaponId: 'wpn_flame' });
      const p1 = world.players[0];
      const p2 = world.players[1];
      p1.shieldCharges = 2;
      p1.iFrames = 0;
      p1.capacitorGauge = 0;
      if (mode === 'coop') {
        p2.x = p1.x + 15_000;
        p2.iFrames = 0;
        p2.capacitorLockoutTicks = 0;
        p2.shieldCharges = 1; // room in capacitor so any leaked credit would show up immediately
        p2.capacitorGauge = 0;
      }

      // Light airborne enemy with 2,000 SubHp (killed by 2,500 ram damage).
      const idx = allocEnemy(world);
      const e = world.pools.enemies[idx]!;
      e.layer = 'air';
      e.x = p1.x;
      e.y = p1.y - 256;
      e.hpSub = 2_000;
      e.maxHpSub = 4_500;
      e.radiusFx = 2_304;
      e.capacitorValue = 15_000;
      e.score = 150;

      stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
      expect(p1.shieldCharges).toBe(1);
      expect(e.hpSub).toBe(-500);
      expect(e.lastHitSource).toBe('ram');
      expect(e.y).toBeLessThan(p1.y - 256); // pushed away deterministically

      stepPlayerDamageAndKills(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
      expect(e.active).toBe(false);
      // 0 Capacitor credited to ANY pilot (including un-locked P2 in 2P co-op!).
      expect(p1.capacitorGauge).toBe(0);
      expect(p2.capacitorGauge).toBe(0);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 4. Campaign Transitions, Economy, D1–D4 & Zero-Leak Boss Practice   */
/* ------------------------------------------------------------------ */

describe('WT1A campaign transitions, economy & D1–D4 contracts', () => {
  it('shared Extend cap (D1): same-tick boss extendOnDefeat + 30th medal with 1 Extend left awards strictly 1 Extend', () => {
    const bossDef = makeTwinCoreBoss({ extendOnDefeat: true });
    const reg = registryWithBoss(bossDef);
    const world = makeWorld({ mode: 'coop' });
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;

    // Already awarded 1 Extend (1 remaining before MAX_EXTENDS_PER_SORTIE = 2).
    expect(awardExtend(world, 0)).toBe(true);
    expect(world.economy.extendsAwarded).toBe(1);
    const livesBefore = world.players[0].lives;

    // Kill all boss parts + place 30th medal directly on P1 in the same tick!
    for (const s of activeBossSlots(world)) s.hpSub = 0;
    world.economy.rawMedalsCollected = 29;
    spawnPickup(world, 'medal', world.players[0].x, world.players[0].y, 0);

    stepWorld(world, 0, 0, reg, { maxSectorIndex: 0 });
    expect(world.boss.defeated).toBe(true);
    expect(world.economy.rawMedalsCollected).toBe(30);
    expect(world.economy.extendsAwarded).toBe(MAX_EXTENDS_PER_SORTIE);
    expect(world.players[0].lives).toBe(livesBefore + 1);
    expect(getEvents(world.events).filter((e) => e.type === 'extend_awarded')).toHaveLength(1);
  });

  it('advanceSector purges surviving non-player entities, redeploys the pilots and opens the cleared stage\'s Refit Bay (10-sector Core cadence: S1 Overhaul + crate, S2 Module)', () => {
    const sec1 = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;
    const sec2: SectorDef = TEST_CONTENT_REGISTRY.sectors[SEC_2_TEST_FIXTURE_ID]!;
    const sec3: SectorDef = { ...sec2, id: 'sec_3_test_tail' as SectorId, index: 2 };
    const registry: ContentRegistry = createTestRegistry({
      sectors: { ...CONTENT_REGISTRY.sectors, [sec2.id]: sec2, [sec3.id]: sec3 } as ContentRegistry['sectors'],
      sectorOrder: [sec1.id, sec2.id, sec3.id],
    });
    expect(registry.contentHash).not.toBe(CONTENT_REGISTRY.contentHash);

    const world = makeWorld({ mode: 'coop', registry });
    // Plant surviving enemies, bullets, hazards, pickups and a deferred Zeppelin crate before S1 -> S2.
    const stray = world.pools.enemies[allocEnemy(world)]!;
    stray.hpSub = 5_000;
    allocEnemyBullet(world);
    allocHazard(world);
    allocPickup(world);
    world.refitOffer.deferredCrateCount = 1;
    world.players[0].chillTicks = 30;
    world.players[1].chillCdAccumBps = 2_000;
    // A clean S1 clear (boss defeated, never timed out) hands off to S2.
    world.boss.active = true;
    world.boss.bossId = 'boss_s1_colossus';
    world.boss.defeated = true;
    world.boss.timedOut = false;

    // S1 -> S2: entities purged, pilots redeployed, the S1 bay opens with the deferred crate appended.
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, registry, { maxSectorIndex: 2 });
    expect([world.timeline.sectorId, world.timeline.sectorIndex]).toEqual([sec2.id, 1]);
    expect(world.pools.enemies.some((e) => e.active)).toBe(false);
    expect(world.pools.enemyBullets.some((b) => b.active)).toBe(false);
    expect(world.pools.hazards.some((h) => h.active)).toBe(false);
    expect(world.pools.pickups.some((pk) => pk.active)).toBe(false);
    expect([world.phase, world.refitOffer.active, world.refitOffer.sectorIndex, world.refitOffer.deferredCrateCount]).toEqual([
      'RefitOffer', true, 0, 0,
    ]);
    expect(world.refitOffer.pilots.map((st) => st.slotQueue)).toEqual([
      ['overhaul', 'crate_module'],
      ['overhaul', 'crate_module'],
    ]);
    // S5 Cryo chill never carries across the hand-off; both pilots land on the canonical co-op launch line.
    expect([world.players[0].chillTicks, world.players[1].chillTicks, world.players[1].chillCdAccumBps]).toEqual([0, 0, 0]);
    const redeployY = sec2.takeoffIntro?.startYFx ?? 76_800;
    expect(world.players.map((p) => [p.x, p.y])).toEqual([
      [divTrunc(PLAYFIELD_W_FX, 2) - 6_144, redeployY],
      [divTrunc(PLAYFIELD_W_FX, 2) + 6_144, redeployY],
    ]);

    // The world is frozen while the bay is open (replay-safe: a step is a no-op, only DraftCommands resolve).
    // Only DraftCommands resolve while the bay is open: an Overhaul step never offers a reroll (zero mutation).
    const frozenHash = computeStateHash(world);
    stepWorld(world, INPUT_BIT.FIRE | INPUT_BIT.RIGHT, 0, registry, { maxSectorIndex: 2 });
    expect(computeStateHash(world)).toBe(frozenHash);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'reroll' }, registry)).toBe(false);
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'swap_0' }, registry)).toBe(false);
    expect(computeStateHash(world)).toBe(frozenHash);
    expect(world.players[0].moduleRerollsRemaining).toBe(1);

    // Resolve through the real engine: 4 picks (Overhaul → Crate per pilot), then S2 resumes.
    const applied: DraftCommand[] = pickRefitOfferForBot(world, registry);
    expect(applied.map((c) => [c.pilot, c.action])).toEqual([
      [0, 'pick_0'], [1, 'pick_0'], [0, 'pick_0'], [1, 'pick_0'],
    ]);
    expect([world.phase, world.refitOffer.active]).toEqual(['Playing', false]);
    for (const p of world.players) {
      expect(p.upgradeMask).not.toBe(0);
      expect(p.moduleRerollsRemaining).toBe(1);
      expect(p.modules).toHaveLength(1);
    }
    const s1Modules = world.players.map((p) => [...p.modules]);
    expect(world.refitOffer.pilots.map((st) => st.moduleRerollCount)).toEqual([0, 0]);

    // S2 -> S3: even sector with no crate deferred opens exactly Module (2 picks).
    world.timeline.sectorClearGraceTicks = 1;
    stepWorld(world, 0, 0, registry, { maxSectorIndex: 2 });
    expect([world.timeline.sectorId, world.timeline.sectorIndex, world.phase]).toEqual([sec3.id, 2, 'RefitOffer']);
    expect(world.refitOffer.pilots.map((st) => st.slotQueue)).toEqual([
      ['module'],
      ['module'],
    ]);
    expect(pickRefitOfferForBot(world, registry)).toHaveLength(2);
    expect(world.phase).toBe('Playing');
    // Each pilot gained a second Module (or replaced its held Active if card 0 was an Active).
    for (let i = 0; i < 2; i++) {
      expect(world.players[i]!.modules.length).toBeGreaterThanOrEqual(1);
      expect(world.players[i]!.modules).not.toEqual(s1Modules[i]);
    }

    // S3 is the final stage of this order: the hand-off goes straight to Victory with zero modals. The fixture
    // stages carry no end boss (`bossId: null`), so the stage clears cleanly and banks the Full-Clear Bonus.
    world.timeline.sectorClearGraceTicks = 1;
    const scoreBeforeClear = world.economy.score;
    stepWorld(world, 0, 0, registry, { maxSectorIndex: 2 });
    expect([world.phase, world.refitOffer.active, world.refitOffer.pickIndex]).toEqual(['Victory', false, 2]);
    expect([world.economy.trueClear, world.economy.bankedRewards.trueClear]).toEqual([true, true]);
    expect(world.economy.score).toBeGreaterThanOrEqual(scoreBeforeClear + 500); // Full-Clear Bonus (+ clean-clear bonus)
  });

  it('banks pure Score through ONE sortie multiplier (medal chain + graze momentum − shatter debt, Threat-capped) with zero Salvage / XP / fragment banking', () => {
    const world = makeWorld({ rules: { threatRank: 4 } });
    const registry = CONTENT_REGISTRY;
    // Nothing banked but boss ids and the Full-Clear flag can ever leave a run in v0.7.
    expect(Object.keys(world.economy.bankedRewards).sort()).toEqual(['clearedBossIds', 'reachedBossIds', 'trueClear']);
    expect('salvage' in world.economy).toBe(false);
    expect(computeSortieMultiplierBps(world, registry)).toBe(BPS_ONE);

    // Sequential composition: +15 % medal chain, +7 % graze momentum, −3 % shatter debt.
    world.economy.medalChainBps = 1_500;
    world.economy.grazeMomentumBps = 700;
    world.economy.shatterDebtBps = 300;
    const composed = BPS_ONE + 1_500 + 700 - 300;
    expect(computeSortieMultiplierBps(world, registry)).toBe(composed);

    // Every former Salvage yield (enemy kill, boss part, sector bonus, medal) lands in `economy.score` through it.
    const before = world.economy.score;
    addScore(world, 1_000, registry);
    expect(world.economy.score).toBe(before + scaleBps(1_000, composed));

    world.economy.medalChainBps = 90_000;
    const cap = threatRankDef(registry, 4).sortieMultCapBps;
    expect(cap).toBeGreaterThan(BPS_ONE);
    expect(computeSortieMultiplierBps(world, registry)).toBe(Math.max(world.rules.sortieMultCapBps, cap));
    world.economy.shatterDebtBps = 90_000;
    world.economy.medalChainBps = 0;
    world.economy.grazeMomentumBps = 0;
    expect(computeSortieMultiplierBps(world, registry)).toBe(BPS_ONE); // never below 1.0x

    // A medal pickup is pure Score at its value (x multiplier, chain stepped +2,500 bps before the payout),
    // with no intermediate sector purse.
    world.economy.shatterDebtBps = 0;
    world.economy.medalChainBps = 1_000;
    const p1 = world.players[0];
    const scoreBefore = world.economy.score;
    spawnPickup(world, 'medal', p1.x, p1.y, 250);
    stepWorld(world, 0, 0, registry, { maxSectorIndex: 0 });
    expect(world.economy.rawMedalsCollected).toBe(1);
    expect(world.economy.medalChainBps).toBe(3_500);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(250, BPS_ONE + 3_500));
    expect(world.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: false });
  });

  it('enforces D2: boss timeout redeploys SittingOut co-op pilot on S1–S5, NEVER on final sector (S6 / maxSectorIndex)', () => {
    // Non-final sector (S1 of 2): boss timeout advances to S2, redeploys SittingOut P2 and still opens S1's Refit Bay.
    const wMid = makeWorld({ mode: 'coop' });
    wMid.players[1].lives = 0;
    wMid.players[1].status = 'SittingOut';
    wMid.boss.timedOut = true;
    wMid.boss.defeated = false;
    wMid.timeline.sectorClearGraceTicks = 1;
    stepWorld(wMid, 0, 0, TEST_CONTENT_REGISTRY, { maxSectorIndex: 1 });
    expect(wMid.timeline.sectorIndex).toBe(1);
    expect(wMid.players[1].status).toBe('Alive');
    expect(wMid.players[1].lives).toBe(1);
    expect(wMid.players[1].shieldCharges).toBe(0);
    // A timeout still opens the cleared stage's bay (an already-collected crate is preserved into it).
    expect([wMid.phase, wMid.refitOffer.active, wMid.refitOffer.sectorIndex]).toEqual(['RefitOffer', true, 0]);

    // Final sector (S6): boss timeout ends GameOver, trueClear=false, NO redeploy and NO Refit Bay.
    const wFinal = makeWorld({ mode: 'coop', sectorId: 'sec_6_sky_citadel' });
    expect(wFinal.timeline.sectorIndex).toBe(5);
    wFinal.players[1].lives = 0;
    wFinal.players[1].status = 'SittingOut';
    wFinal.boss.timedOut = true;
    wFinal.boss.defeated = false;
    wFinal.timeline.sectorClearGraceTicks = 1;
    stepWorld(wFinal, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(wFinal.phase).toBe('GameOver');
    expect(wFinal.economy.trueClear).toBe(false);
    expect(wFinal.economy.bankedRewards.trueClear).toBe(false);
    expect(wFinal.players[1].status).toBe('SittingOut');
    expect(wFinal.players[1].lives).toBe(0);
    expect(wFinal.refitOffer.active).toBe(false);
  });

  it('enforces D3 Drop-In maxWeaponLevel = 3 (applyPowerIconToPilot, pIconsRequiredForNextTier, kind: max, surplus Score, beacon recovery) & D4 Drop-In reward rules', () => {
    expect(pIconsRequiredForNextTier(3, 3)).toBe(0);
    expect(pIconsRequiredForNextTier(2, 3)).toBe(2);

    const dropInRules: Partial<WorldRules> = {
      runKind: 'drop_in',
      maxWeaponLevel: 3,
      rewardsEnabled: true,
      fullClearEligible: false,
    };
    const world = makeWorld({ mode: 'coop', startWeaponLevel: 4, rules: dropInRules });
    const p1 = world.players[0];
    const p2 = world.players[1];
    // Clamped at launch to maxWeaponLevel = 3.
    expect([p1.weaponLevel, p2.weaponLevel, world.rules.maxWeaponLevel]).toEqual([3, 3, 3]);
    expect(applyPowerIconToPilot(p1, 3)).toBe('surplus');

    // Drop both pilots to Lv 2, collect 2 P icons (v0.5 [1,2,3,4,5] curve) -> Lv 3 emitting weapon_level_up kind:'max'!
    p1.weaponLevel = 2;
    p1.pIconsInTier = 0;
    p2.weaponLevel = 2;
    p2.pIconsInTier = 0;
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect([p1.weaponLevel, p1.pIconsInTier]).toEqual([2, 1]);
    // One icon advances every pilot still in the sortie on their own tier.
    expect([p2.weaponLevel, p2.pIconsInTier]).toEqual([2, 1]);

    spawnPickup(world, 'power', p1.x, p1.y, 0);
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect([p1.weaponLevel, p1.pIconsInTier, p2.weaponLevel, p2.pIconsInTier]).toEqual([3, 0, 3, 0]);
    const maxEv = getEvents(world.events).find((e) => e.type === 'weapon_level_up' && e.pilot === 0);
    expect([maxEv?.kind, maxEv?.value, maxEv?.chain]).toEqual(['max', 3, 2]);
    expect(world.hitStopTicks).toBe(4); // MAX level pays the 4t hit-stop

    // Next P icon at Lv 3 pays surplus ONCE: +1,000 Score (x multiplier) + 30,000 raw Capacitor to the collector.
    for (let t = 0; t < 5; t++) stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 }); // drain hitstop
    expect(world.hitStopTicks).toBe(0);
    const mult = computeSortieMultiplierBps(world, CONTENT_REGISTRY);
    const scoreBefore = world.economy.score;
    p1.shieldCharges = 0; // room in the capacitor: the full raw credit lands on the gauge
    const gaugeBefore = p1.capacitorGauge;
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect(p1.weaponLevel).toBe(3);
    expect(world.economy.score).toBe(scoreBefore + scaleBps(1_000, mult));
    expect(p1.capacitorGauge).toBe(gaugeBefore + 30_000 + CAPACITOR_TRICKLE_PER_TICK);
    const surplusEv = getEvents(world.events).find((e) => e.type === 'power_pickup' && e.pilot === 0);
    expect([surplusEv?.kind, surplusEv?.value]).toEqual(['surplus', 1_000]);

    // Beacon recovery in Drop-In preserves Lv 3 under v0.4 zero hit-loss and clamps cleanly at maxWeaponLevel = 3.
    p2.status = 'DownedBeacon';
    p2.beacon.active = true;
    p2.beacon.x = p2.x;
    p2.beacon.y = p2.y;
    p2.beacon.remainingTicks = 1;
    p2.beacon.touchedByPartner = false;
    p2.beacon.preDeathLevel = 2;
    p2.beacon.preDeathPIcons = 0;
    p2.beacon.interveningPIcons = 3;
    p2.beacon.interveningPaidPIcons = 0;
    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p2.status).toBe('Alive');
    expect(p2.weaponLevel).toBe(3);
    expect(getEvents(world.events).some((e) => e.type === 'weapon_level_up' && e.pilot === 1 && e.kind === 'max')).toBe(true);
    expect(RESCUE_BEACON_FAST_TICKS).toBeLessThan(RESCUE_BEACON_FULL_TICKS);

    // D4: a Drop-In boss spawn records reachedBossIds; the Full Dismantle never banks clearedBossIds, pays pure
    // Score through the single multiplier (every part + boss + dismantle bonus) and grants the +1 Module reroll.
    const wBoss = makeWorld({ startWeaponLevel: 3, rules: dropInRules });
    const p = wBoss.players[0];
    expect(p.moduleRerollsRemaining).toBe(1);
    spawnBoss(wBoss, 'boss_s1_colossus', CONTENT_REGISTRY);
    expect(wBoss.economy.bankedRewards.reachedBossIds).toEqual(['boss_s1_colossus']);
    wBoss.boss.entryRemainingTicks = 0;
    const bossDef = CONTENT_REGISTRY.bosses.boss_s1_colossus;
    // Core into the last phase first: the staged tender hardpoints unfold and count towards the dismantle.
    for (const s of activeBossSlots(wBoss)) if (isBossCoreUid(wBoss.boss, s.uid)) s.hpSub = 1;
    stepBossAI(wBoss, CONTENT_REGISTRY);
    expect(wBoss.boss.phaseIndex).toBe(bossDef.phases.length - 1);
    const parts = activeBossSlots(wBoss);
    const hardpointScore = parts.filter((s) => !isBossCoreUid(wBoss.boss, s.uid)).reduce((sum, s) => sum + 2_500 + s.scoreValue, 0);
    for (const s of parts) s.hpSub = 0;
    const scoreBeforeBoss = wBoss.economy.score;
    stepPlayerDamageAndKills(wBoss, CONTENT_REGISTRY, getLiveOverhaulContext(wBoss, CONTENT_REGISTRY));
    settleBossOutcome(wBoss, CONTENT_REGISTRY);
    expect([wBoss.boss.defeated, wBoss.boss.fullDismantled]).toEqual([true, true]);
    expect(wBoss.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: ['boss_s1_colossus'], trueClear: false });
    expect(wBoss.economy.fullDismantles).toBe(1);
    const bossMult = computeSortieMultiplierBps(wBoss, CONTENT_REGISTRY);
    expect(wBoss.economy.score).toBe(scoreBeforeBoss + scaleBps(hardpointScore + bossDef.scoreReward + bossDef.fullDismantleBonusScore, bossMult));
    expect(wBoss.players.map((pl) => pl.moduleRerollsRemaining)).toEqual([2, 1]); // benched P2 forfeits the team credit
    expect(wBoss.refitOffer.active).toBe(false);
  });

  it('enforces the complete rules.rewardsEnabled === false zero-leak contract on every banked reward & Full-Clear write', () => {
    const practiceRules: Partial<WorldRules> = {
      runKind: 'boss_practice',
      startSegmentIndex: 7,
      practicePhase: 1,
      maxSectorIndex: 0,
      rewardsEnabled: false,
      fullClearEligible: false,
    };
    const world = makeWorld({ startWeaponLevel: 4, rules: practiceRules });
    expect([world.rules.runKind, world.rules.rewardsEnabled, world.rules.fullClearEligible]).toEqual(['boss_practice', false, false]);
    initSectorTimeline(world, 'sec_1_emerald_foothills', 0, CONTENT_REGISTRY, 7);

    // Surplus power icon & pickups never mint a banked reward of any kind.
    const p1 = world.players[0];
    spawnPickup(world, 'power', p1.x, p1.y, 0);
    spawnPickup(world, 'medal', p1.x, p1.y, 50);
    spawnPickup(world, 'bomb', p1.x, p1.y, 0);
    spawnPickup(world, 'retrofit_crate', p1.x, p1.y, 0);
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect(world.economy.rawMedalsCollected).toBe(1);

    // Spawn & full-dismantle the boss (segment 7) + complete the clear grace.
    expect(world.boss.active).toBe(true);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual([]); // Boss Practice never records reached ids
    world.boss.entryRemainingTicks = 0;
    // Stage Phase 0 -> Phase 1 so S1's rear tender turrets unfold before Full Dismantle.
    for (const s of activeBossSlots(world)) {
      if (s.uid === world.boss.coreUid) s.hpSub = Math.floor(s.maxHpSub * 0.5);
      else s.hpSub = 0;
    }
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    world.hitStopTicks = 0; // clear Phase-1 part-break hit-stop before finishing Phase-2 tender + core
    for (const s of activeBossSlots(world)) s.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect([world.boss.defeated, world.boss.fullDismantled]).toEqual([true, true]);
    // v0.8 D6: the boss-death hit-stop freezes the world before the clear grace runs down.
    for (let t = 0; t < BOSS_DEATH_HITSTOP_TICKS + SECTOR_CLEAR_GRACE_TICKS; t++) {
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    }
    expect(world.phase).toBe('Victory');

    // ZERO leak across EVERY bankedRewards & economy reward field (the in-run Module reroll team credit is not a reward).
    expect(world.economy.bankedRewards).toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: false });
    expect([world.economy.fullDismantles, world.economy.trueClear]).toEqual([0, false]);
    expect(world.refitOffer.active).toBe(false);
    expect(world.players.map((p) => p.moduleRerollsRemaining)).toEqual([2, 1]); // benched P2 forfeits the team credit
  });
});


/* ------------------------------------------------------------------ */
/* WT1-Rem — Wave 1 Review Council P0 & P1 Regression Gates            */
/* ------------------------------------------------------------------ */

describe('WT1-Rem remediation regression gates', () => {
  it('P0-1a: airborne pod push-out near left playfield edge clears BOTH struck pod circle and boss hullContactBox', () => {
    const baseBoss = makeAirborneStagedBoss();
    const podRadiusFx = 14 * FX_SCALE; // 14 px
    const bossDef: BossDef = {
      ...baseBoss,
      hullContactBox: { halfW: 36 * FX_SCALE, halfH: 20 * FX_SCALE },
      parts: [
        {
          ...baseBoss.parts[0]!,
          id: 'boss_s1_colossus_turret_fl',
          activeFromPhase: 0,
          hitboxRadiusFx: podRadiusFx,
          offsetXFx: -48 * FX_SCALE, // puts pod at x = 16 px when boss.x = 64 px
          offsetYFx: 0,
        },
        {
          ...baseBoss.parts[1]!,
          id: 'boss_s1_colossus_turret_fr',
          activeFromPhase: 0,
          hitboxRadiusFx: podRadiusFx,
          offsetXFx: 48 * FX_SCALE,
          offsetYFx: 0,
        },
        {
          ...baseBoss.parts[4]!,
          id: 'boss_s1_colossus_core',
          activeFromPhase: 0,
          offsetXFx: 0,
          offsetYFx: 0,
        },
      ],
    };
    const reg = registryWithBoss(bossDef);
    const world = makeWorld({ weaponId: 'wpn_flame' });
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;
    world.boss.x = 64 * FX_SCALE;
    world.boss.y = 120 * FX_SCALE;
    // Sync parts explicitly to world.boss position
    const pod = activeBossSlots(world).find((s) => s.bossPartId === 'boss_s1_colossus_turret_fl')!;
    pod.x = 16 * FX_SCALE; // exact council probe: pod at x = 16 px with 14 px contact radius
    pod.y = 120 * FX_SCALE;
    const otherPod = activeBossSlots(world).find((s) => s.bossPartId === 'boss_s1_colossus_turret_fr')!;
    otherPod.x = 112 * FX_SCALE;
    otherPod.y = 120 * FX_SCALE;
    const core = activeBossSlots(world).find((s) => s.bossPartId === 'boss_s1_colossus_core')!;
    core.x = world.boss.x;
    core.y = world.boss.y;

    // Place shielded pilot between pod center and left wall so radial -X push clamps against PLAYER_MIN_X_FX (8 px).
    const p1 = world.players[0];
    const hitR = pilotHitboxRadiusFx(p1);
    p1.x = 12 * FX_SCALE;
    p1.y = 120 * FX_SCALE;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.shieldCharges = 2;
    p1.iFrames = 0;

    stepCollisionsShatterAndBeacons(world, reg);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.x).toBeGreaterThanOrEqual(PLAYER_MIN_X_FX);
    expect(p1.x).toBeLessThanOrEqual(PLAYER_MAX_X_FX);
    expect(p1.y).toBeGreaterThanOrEqual(PLAYER_MIN_Y_FX);
    expect(p1.y).toBeLessThanOrEqual(PLAYER_MAX_Y_FX);

    // Must be strictly outside the struck pod's contact circle
    expect(fxWithinRadius(p1.x, p1.y, pod.x, pod.y, pod.radiusFx + hitR)).toBe(false);
    // Must be strictly outside ALL active airborne boss parts
    for (const part of activeBossSlots(world)) {
      expect(fxWithinRadius(p1.x, p1.y, part.x, part.y, part.radiusFx + hitR)).toBe(false);
    }
    // Must be strictly outside the boss hullContactBox
    const box = bossDef.hullContactBox!;
    const nx = Math.max(world.boss.x - box.halfW, Math.min(p1.x, world.boss.x + box.halfW));
    const ny = Math.max(world.boss.y - box.halfH, Math.min(p1.y, world.boss.y + box.halfH));
    expect(fxWithinRadius(p1.x, p1.y, nx, ny, hitR)).toBe(false);
  });

  it('P0-1b: swept hull collision uses exact rounded corners so a diagonal dash passing 2.83 px from a corner does NOT shatter', () => {
    const bossDef = makeAirborneStagedBoss({
      hullContactBox: { halfW: 48 * FX_SCALE, halfH: 24 * FX_SCALE },
    });
    const reg = registryWithBoss(bossDef);
    const world = makeWorld({ weaponId: 'wpn_flame' });
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;
    world.boss.x = 120 * FX_SCALE;
    world.boss.y = 100 * FX_SCALE;
    // Move pods far away so only hullContactBox is under test
    for (const s of activeBossSlots(world)) {
      s.x = world.boss.x;
      s.y = world.boss.y;
      s.radiusFx = FX_SCALE;
    }

    const bx1 = world.boss.x + bossDef.hullContactBox!.halfW; // 168 px
    const by1 = world.boss.y + bossDef.hullContactBox!.halfH; // 124 px

    // Torch Bulwark hitbox: 2.25 px (the per-pilot `combatStats.hitboxRadiusFx` the swept test reads).
    const p1 = world.players[0];
    expect(pilotHitboxRadiusFx(p1)).toBe(576);

    // Diagonal dash from (bx1, by1 + 4 px) to (bx1 + 4 px, by1):
    // closest point to corner (bx1, by1) is midpoint (bx1 + 2 px, by1 + 2 px), distance = sqrt(8) ≈ 2.828 px > 2.25 px!
    p1.dashTicksRemaining = 5;
    p1.prevX = bx1;
    p1.prevY = by1 + 4 * FX_SCALE;
    p1.x = bx1 + 4 * FX_SCALE;
    p1.y = by1;
    p1.shieldCharges = 2;
    p1.iFrames = 0;
    stepCollisionsShatterAndBeacons(world, reg);
    expect(p1.shieldCharges).toBe(2);
    expect(p1.stats.shatters).toBe(0);

    // Control: diagonal dash from (bx1, by1 + 2 px) to (bx1 + 2 px, by1):
    // closest point to corner (bx1, by1) is (bx1 + 1 px, by1 + 1 px), distance = sqrt(2) ≈ 1.414 px <= 2.25 px -> MUST shatter!
    p1.dashTicksRemaining = 5;
    p1.prevX = bx1;
    p1.prevY = by1 + 2 * FX_SCALE;
    p1.x = bx1 + 2 * FX_SCALE;
    p1.y = by1;
    p1.iFrames = 0;
    stepCollisionsShatterAndBeacons(world, reg);
    expect(p1.shieldCharges).toBe(1);
    expect(p1.stats.shatters).toBe(1);
  });

  it('P0-2: both enemy rail_line/beam and boss beam guarantee exact harmless telegraphTicks through stepWorld before hitting', () => {
    for (const telegraphTicks of [1, 3] as const) {
      // 1. Enemy rail_line beam via stepWorld
      const railAttack: EnemyAttackDef & { beamLengthFx: number; telegraphTicks: number; durationTicks: number } = {
        pattern: 'rail_line' as EnemyAttackDef['pattern'],
        cooldownTicks: 200,
        firstShotDelayTicks: 1,
        rangeFx: 80_000,
        bulletShape: 'needle',
        bulletDamageSub: 100,
        bulletSpeedFx: 0,
        bulletCount: 1,
        spreadAng: 0,
        bulletRadiusFx: 1_024,
        grazeEligible: true,
        isBeam: true,
        beamLengthFx: 40_000,
        telegraphTicks,
        durationTicks: 30,
      };
      const enemyDef: EnemyDef = {
        ...CONTENT_REGISTRY.enemies.enemy_aa_turret,
        attacks: [railAttack],
      };
      const enemyReg: ContentRegistry = {
        ...CONTENT_REGISTRY,
        enemies: { ...CONTENT_REGISTRY.enemies, enemy_aa_turret: enemyDef },
      };
      const wEnemy = makeWorld({ weaponId: 'wpn_flame' });
      wEnemy.timeline.scrollSpeedFx = 0;
      const pEnemy = wEnemy.players[0];
      pEnemy.x = 34_560;
      pEnemy.y = 40_000;
      pEnemy.prevX = pEnemy.x;
      pEnemy.prevY = pEnemy.y;
      pEnemy.shieldCharges = 2;
      pEnemy.iFrames = 0;

      const idx = allocEnemy(wEnemy);
      const turret = wEnemy.pools.enemies[idx]!;
      turret.enemyId = 'enemy_aa_turret';
      turret.layer = 'ground';
      turret.path = 'scroll_ground';
      turret.x = 34_560;
      turret.y = 20_000;
      turret.hpSub = 50_000;
      turret.maxHpSub = 50_000;
      turret.radiusFx = 3_072;
      turret.shutterOpen = true;
      turret.attackTimers = [1];

      // Spawn tick t + remaining telegraph ticks (telegraphTicks total harmless ticks)
      for (let tick = 0; tick < telegraphTicks; tick++) {
        stepWorld(wEnemy, 0, 0, enemyReg, { maxSectorIndex: 0 });
        const beam = wEnemy.pools.enemyBullets.find((b) => b.active && b.isBeam);
        expect(beam, `enemy beam telegraph=${telegraphTicks} tick=${tick} must exist`).toBeDefined();
        expect(beam!.telegraphTicks).toBe(telegraphTicks - tick);
        expect(pEnemy.shieldCharges, `enemy beam must be harmless on telegraph tick ${tick}`).toBe(2);
      }
      // Exact tick telegraph expires -> becomes lethal!
      stepWorld(wEnemy, 0, 0, enemyReg, { maxSectorIndex: 0 });
      expect(pEnemy.shieldCharges, `enemy beam telegraph=${telegraphTicks} must hit on tick ${telegraphTicks}`).toBe(1);

      // 2. Boss beam via stepWorld
      const bossBeamAttack: EnemyAttackDef & { beamLengthFx: number; telegraphTicks: number; durationTicks: number } = {
        ...railAttack,
        pattern: 'beam' as EnemyAttackDef['pattern'],
      };
      const baseBoss = CONTENT_REGISTRY.bosses.boss_s1_colossus;
      const bossDef: BossDef = {
        ...baseBoss,
        pointBlankHazard: null,
        parts: baseBoss.parts.map((pt) => ({ ...pt, attacks: [] })),
        phases: baseBoss.phases.map((ph, i) =>
          i === 0 ? { ...ph, coreAttacks: [bossBeamAttack], spawnEvents: [] } : { ...ph, coreAttacks: [], spawnEvents: [] },
        ),
      };
      const bossReg = registryWithBoss(bossDef);
      const wBoss = makeWorld({ weaponId: 'wpn_flame' });
      spawnBoss(wBoss, bossDef.id, bossReg);
      wBoss.boss.entryRemainingTicks = 0;
      wBoss.boss.x = 34_560;
      wBoss.boss.y = 20_000;
      wBoss.boss.attackTimers = [1];
      const pBoss = wBoss.players[0];
      pBoss.x = 34_560;
      pBoss.y = 40_000;
      pBoss.prevX = pBoss.x;
      pBoss.prevY = pBoss.y;
      pBoss.shieldCharges = 2;
      pBoss.iFrames = 0;

      for (let tick = 0; tick < telegraphTicks; tick++) {
        stepWorld(wBoss, 0, 0, bossReg, { maxSectorIndex: 0 });
        const beam = wBoss.pools.enemyBullets.find((b) => b.active && b.isBeam);
        expect(beam, `boss beam telegraph=${telegraphTicks} tick=${tick} must exist`).toBeDefined();
        expect(beam!.telegraphTicks).toBe(telegraphTicks - tick);
        expect(pBoss.shieldCharges, `boss beam must be harmless on telegraph tick ${tick}`).toBe(2);
      }
      stepWorld(wBoss, 0, 0, bossReg, { maxSectorIndex: 0 });
      expect(pBoss.shieldCharges, `boss beam telegraph=${telegraphTicks} must hit on tick ${telegraphTicks}`).toBe(1);
    }
  });

  it('P1-1: wide capsule beam at x = -17 px with radius = 26 px is NOT prematurely culled and hits pilot at x = 8 px', () => {
    const world = makeWorld({ weaponId: 'wpn_flame' });
    const p1 = world.players[0];
    p1.x = 8 * FX_SCALE; // 2_048 Fx (left playfield edge)
    p1.y = 80 * FX_SCALE;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    p1.shieldCharges = 2;
    p1.iFrames = 0;

    const idx = allocEnemyBullet(world);
    const beam = world.pools.enemyBullets[idx]!;
    beam.isBeam = true;
    beam.logicalBeamId = beam.uid;
    beam.x = -17 * FX_SCALE; // -4_352 Fx (< -BULLET_OFFSCREEN_MARGIN_FX = -4_096 Fx!)
    beam.y = 20 * FX_SCALE;
    beam.vx = 0;
    beam.vy = 0;
    beam.angleAng = ANGLE_DOWN;
    beam.lengthFx = 120 * FX_SCALE;
    beam.radiusFx = 26 * FX_SCALE; // 6_656 Fx -> reaches x = +9 px!
    beam.telegraphTicks = 0;
    beam.maxAgeTicks = 60;

    stepMotionAndEnemyAI(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
    expect(beam.active).toBe(true); // NOT prematurely culled!

    stepCollisionsShatterAndBeacons(world, CONTENT_REGISTRY);
    expect(p1.shieldCharges).toBe(1); // Hits pilot at x = 8 px!

    // Once beyond -(BULLET_OFFSCREEN_MARGIN_FX + radiusFx), it IS cleanly culled.
    beam.x = -43 * FX_SCALE; // -11_008 Fx < -(4_096 + 6_656 = 10_752 Fx)
    stepMotionAndEnemyAI(world, CONTENT_REGISTRY, getLiveOverhaulContext(world, CONTENT_REGISTRY));
    expect(beam.active).toBe(false);
  });

  it('P1-2: destroying two guards of the same armorGroup on the same tick emits boss_armor_broken strictly once', () => {
    const bossDef = makeTwinCoreBoss();
    const reg = registryWithBoss(bossDef);
    const world = makeWorld();
    spawnBoss(world, bossDef.id, reg);
    world.boss.entryRemainingTicks = 0;

    // Kill both guards of armorGroup 0 on the exact same tick (turret_fl and turret_rl).
    const g0Guards = activeBossSlots(world).filter(
      (s) => !isBossCoreUid(world.boss, s.uid) && s.stateParam === 0,
    );
    expect(g0Guards.length).toBeGreaterThanOrEqual(2);
    for (const guard of g0Guards) guard.hpSub = 0;

    stepPlayerDamageAndKills(world, reg, getLiveOverhaulContext(world, reg));
    const brokenGroup0 = getEvents(world.events).filter((e) => e.type === 'boss_armor_broken' && e.value === 0);
    expect(brokenGroup0).toHaveLength(1);
  });
});
