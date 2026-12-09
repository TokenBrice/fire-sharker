/**
 * Fire Sharker v0.7 — Wave 3.2 Seat 3.2D live-sim Refit Bay & buildcraft suite
 * (IMPLEMENTATION_PLAN_V0.7 §1.4–1.5, §2.2–2.4, §3.1).
 *
 * Replaces the retired v0.6 Hades buildcraft suites (`buildcraftingWave2`, `hadesBuildcraft`: Evolutions,
 * Hammers, Boons, Retrofits, Mirror, Contracts, Mastery, Pom Overcharge are all gone in the zero-Hangar
 * cut-over). Everything here drives the REAL `stepWorld` pipeline and the replay-safe
 * `applyDraftCommandToWorld`; no DraftCommand is ever applied to a hand-built `refitOffer` blob.
 *
 *   - Core S1–S5 combined post-boss stepper `[Overhaul → Module → deferred Crate]`, S6 immediate crate bay
 *   - Classic 10-stage cadence (9 pauses: odd stages incl. the no-boss Stage 1 → Overhaul, even → Module, C10 none)
 *   - Missable Zeppelin crate: an escaped Zeppelin or an off-screen crate is lost forever (ZERO queue-on-escape),
 *     a crate still on the field at the boss defeat is auto-vacuumed, an S1–S5 boss timeout keeps a collected crate
 *   - Threat 4 disables Zeppelin crates (`medal_cache`), Threat 5 offers 2 Module cards (`pick_2` rejected),
 *     Arcade Pure opens 0 Refit modals
 *   - Doctrine Kits & Boss Practice "My Last Build" inject at tick 0 (0 modals, Threat 4–5 par-module clamp)
 *   - Live Overhaul firing (N1 / N2 / N3) and System Module activation across all 5 planes, incl. the 8-bay
 *     inline SWAP, per-pilot rerolls and the Full Dismantle `+1` reroll capped at 3
 */
import { describe, expect, it } from 'vitest';
import { DOCTRINE_KIT_ORDER, DOCTRINE_KITS, type DoctrineKitId } from '@content/doctrineKits';
import { CLASSIC_REFIT_SCHEDULE, CORE_REFIT_SCHEDULE, PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import { CONTENT_REGISTRY } from '@content/registry';
import { SYSTEM_MODULE_ORDER, isModuleEligibleForPlane, type SystemModuleId } from '@content/systemModules';
import {
  resolveSectorDef,
  type CampaignSectorId,
  type SpawnEventDef,
  type WeaponId,
} from '@content/types';
import { SHOT_BEHAVIOR, type DraftCommand, type PracticeBuildSnapshot, type V07RunKind } from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES } from '@content/weaponPlanes';
import { WEAPON_UPGRADES, upgradeBit } from '@content/weaponUpgrades';
import {
  BOSS_RESERVED_SLOTS,
  BPS_ONE,
  HEAVY_KILL_HITSTOP_TICKS,
  MAX_WEAPON_LEVEL,
  PLAYFIELD_H_FX,
  PLAYER_PICKUP_R_FX,
  SYS_FLAG,
  SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import { scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { getEvents } from '@sim/state/events';
import {
  allocBossEnemy,
  allocEnemyBullet,
  allocEnemy,
  type EnemyBulletSlot,
  type EnemySlot,
  type PickupSlot,
} from '@sim/state/pools';
import {
  INPUT_BIT,
  campaignSectorIndexOf,
  computeStateHash,
  type WorldRules,
  type WorldState,
} from '@sim/state/world';
import { spawnBoss, settleBossOutcome } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnPickup } from '@sim/systems/economy';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import {
  MAX_MODULE_BAYS,
  MAX_MODULE_REROLLS,
  buildModuleOffer,
  buildOverhaulOffer,
  grantFullDismantleReroll,
  installPilotModules,
  openImmediateCrateOffer,
} from '@sim/systems/refitOffer';
import { createV07WorldInit, createWorldFromV07Init, pickRefitOfferForBot, runCampaignBot } from './bots/campaignBots';

const REG = CONTENT_REGISTRY;
const S1: CampaignSectorId = 'sec_1_emerald_foothills';
const S6: CampaignSectorId = 'sec_6_sky_citadel';
const ALL_WEAPONS: readonly WeaponId[] = [...WEAPON_PLANE_ORDER];
/** Overhaul family 0 ranks I–III (one Capstone) for every plane. */
const FAMILY0_MASK: number = (1 << upgradeBit(0, 1)) | (1 << upgradeBit(0, 2)) | (1 << upgradeBit(0, 3));

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

interface LiveOpts {
  readonly sectorId?: CampaignSectorId;
  readonly weapons?: readonly [WeaponId, WeaponId | null];
  readonly mode?: 'solo' | 'coop';
  readonly maxSectorIndex?: number;
  readonly startWeaponLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  readonly threatRank?: number;
  readonly arcadePure?: boolean;
  readonly runKind?: V07RunKind;
  readonly doctrineKits?: readonly [DoctrineKitId | null, DoctrineKitId | null];
  readonly practiceSnapshot?: readonly [PracticeBuildSnapshot | null, PracticeBuildSnapshot | null];
  readonly rules?: Partial<WorldRules>;
  readonly seed?: number;
}

/** Live v0.7 world through the canonical launch path (sector timeline entered at segment 0). */
function liveWorld(opts: LiveOpts = {}): WorldState {
  const sectorId = opts.sectorId ?? S1;
  const weapons = opts.weapons ?? ['wpn_spread', null];
  const init = createV07WorldInit({
    seed: opts.seed ?? 20_261_208,
    sectorId,
    registry: REG,
    weapons,
    mode: opts.mode ?? (weapons[1] === null ? 'solo' : 'coop'),
    maxSectorIndex: opts.maxSectorIndex ?? campaignSectorIndexOf(REG, sectorId),
    startWeaponLevel: opts.startWeaponLevel ?? 1,
    threatRank: opts.threatRank ?? 0,
    arcadePure: opts.arcadePure ?? false,
    runKind: opts.runKind ?? 'campaign',
    doctrineKits: opts.doctrineKits ?? [null, null],
    practiceSnapshot: opts.practiceSnapshot ?? [null, null],
    rules: opts.rules,
  });
  return createWorldFromV07Init(init, REG);
}

/** The authored Core Zeppelin wave (`hover_then_leave`, guaranteed `retrofit_crate`), spawned mid-field. */
const ZEPPELIN_WAVE: SpawnEventDef = {
  atTick: 0,
  enemyId: 'enemy_retrofit_zeppelin',
  count: 1,
  spacingTicks: 0,
  xFracBps: 5_000,
  xStepBps: 0,
  entryOffsetFx: 6_144,
  hpScaleBps: 10_000,
  path: 'hover_then_leave',
};

function spawnZeppelin(world: WorldState, y = 60_000): EnemySlot {
  spawnEnemyFromEvent(world, ZEPPELIN_WAVE, 0, REG);
  const z = world.pools.enemies.find((e) => e.active && e.enemyId === 'enemy_retrofit_zeppelin')!;
  z.y = y;
  z.spawnY = y;
  return z;
}

function crateOnField(world: WorldState): PickupSlot | null {
  return world.pools.pickups.find((pk) => pk.active && pk.kind === 'retrofit_crate') ?? null;
}

/** Kills the Zeppelin through the real kill settlement so its guaranteed drop lands on the field. */
function dropZeppelinCrate(world: WorldState, zeppelin: EnemySlot): void {
  zeppelin.hpSub = 0;
  stepWorld(world, 0, 0, REG, { maxSectorIndex: world.rules.maxSectorIndex });
  expect(zeppelin.active).toBe(false);
  // v0.8 D6: a heavy (large-explosion) kill freezes the world for HEAVY_KILL_HITSTOP_TICKS; step through it.
  expect(world.hitStopTicks).toBe(HEAVY_KILL_HITSTOP_TICKS);
  while (world.hitStopTicks > 0) stepWorld(world, 0, 0, REG, { maxSectorIndex: world.rules.maxSectorIndex });
}

/** Flies the pilot onto the crate for one live tick so `stepPickupsAndEconomy` → `resolveCratePickup` run. */
function collectCrate(world: WorldState, pilot: 0 | 1 = 0): void {
  const crate = crateOnField(world);
  expect(crate).not.toBeNull();
  const p = world.players[pilot];
  p.x = crate!.x;
  p.y = crate!.y;
  p.prevX = p.x;
  p.prevY = p.y;
  stepWorld(world, 0, 0, REG, { maxSectorIndex: world.rules.maxSectorIndex });
  expect(crateOnField(world)).toBeNull();
}

/** Ends the current stage on this tick as a real boss clear / timeout and lets `advanceSector` hand off. */
function forceStageEnd(world: WorldState, kind: 'clean' | 'timeout' = 'clean', maxSectorIndex = world.rules.maxSectorIndex): void {
  // v0.8 D6: let any pending hit-stop (e.g. a heavy Zeppelin kill) run out first so the forced end lands on a live tick.
  while (world.hitStopTicks > 0) stepWorld(world, 0, 0, REG, { maxSectorIndex });
  const bossId = resolveSectorDef(REG, world.timeline.sectorId).bossId;
  world.boss.active = true;
  world.boss.bossId = bossId;
  world.boss.defeated = kind === 'clean' && bossId !== null;
  world.boss.timedOut = kind === 'timeout';
  world.timeline.sectorClearGraceTicks = 1;
  stepWorld(world, 0, 0, REG, { maxSectorIndex });
}

function pick(world: WorldState, pilot: 0 | 1, action: DraftCommand['action']): boolean {
  return applyDraftCommandToWorld(world, { atTick: world.tick, pilot, action }, REG);
}

/**
 * Opens an immediate crate-only bay mid-stage the way `resolveCratePickup` wires it on Core S6:
 * the engine opener builds the per-pilot queues, the caller flips `phase` to `'RefitOffer'`.
 */
function openCrateBay(world: WorldState, sectorIndex: number, threatRank: number, arcadePure: boolean): boolean {
  if (!openImmediateCrateOffer(world, sectorIndex, threatRank, arcadePure, REG)) return false;
  world.phase = 'RefitOffer';
  return true;
}

function queues(world: WorldState): string[][] {
  return world.refitOffer.pilots.map((st) => [...st.slotQueue]);
}

describe('Refit Bay — Core S1–S5 combined post-boss stepper (live stepWorld + applyDraftCommandToWorld)', () => {
  it('S1: a collected Zeppelin crate defers into the post-boss bay as [Overhaul → Module → Crate Module] and resolves slot by slot', () => {
    const world = liveWorld({ maxSectorIndex: 1 });
    const p = world.players[0];
    expect(CORE_REFIT_SCHEDULE[0]).toMatchObject({ postBossSlots: ['overhaul', 'module'], deferCrateToPostBoss: true });

    // Zeppelin → crate → collected: nothing opens mid-stage, the crate only defers.
    const zeppelin = spawnZeppelin(world);
    dropZeppelinCrate(world, zeppelin);
    expect(crateOnField(world)).not.toBeNull();
    expect([world.phase, world.refitOffer.deferredCrateCount, world.refitOffer.pickIndex]).toEqual(['Playing', 0, 0]);
    collectCrate(world);
    expect([world.phase, world.refitOffer.deferredCrateCount, world.refitOffer.active]).toEqual(['Playing', 1, false]);
    expect(getEvents(world.events).some((e) => e.type === 'pickup_collected' && e.kind === 'retrofit_crate')).toBe(true);

    // Boss clear → the combined bay opens with the deferred crate appended as a third slot.
    forceStageEnd(world);
    expect([world.timeline.sectorId, world.timeline.sectorIndex]).toEqual(['sec_2_azure_armada', 1]);
    expect([world.phase, world.refitOffer.active, world.refitOffer.sectorIndex, world.refitOffer.deferredCrateCount, world.refitOffer.pickIndex]).toEqual([
      'RefitOffer', true, 0, 0, 1,
    ]);
    expect(queues(world)).toEqual([['overhaul', 'module', 'crate_module'], []]); // solo: P2 benched with an empty queue
    const st = world.refitOffer.pilots[0];
    expect([st.slotIndex, st.overhaulOptions, st.moduleOptions]).toEqual([0, buildOverhaulOffer('wpn_spread', 0, REG), []]);
    expect(st.overhaulOptions).toEqual(['wu_spread_flak_1', 'wu_spread_buckshot_1', 'wu_spread_ricochet_1']);
    expect(world.refitOffer.pilots[1].slotIndex).toBe(0);

    // Overhaul cards hide reroll; SWAP outside a SWAP and pick_1 / pick_2 past the offer are rejected with zero mutation.
    const before = computeStateHash(world);
    expect(pick(world, 0, 'reroll')).toBe(false);
    expect(pick(world, 0, 'swap_0')).toBe(false);
    expect(pick(world, 0, 'swap_skip')).toBe(false);
    expect(pick(world, 0, 'pick_3' as DraftCommand['action'])).toBe(false);
    expect(computeStateHash(world)).toBe(before);

    // 1/3 Overhaul: deterministic next rank, 0 RNG consumed.
    const simRng = world.simRng.state;
    const lootRng = world.lootRng.state;
    expect(pick(world, 0, 'pick_0')).toBe(true);
    expect(p.upgradeMask).toBe(1 << WEAPON_UPGRADES.wu_spread_flak_1.bit);
    expect([world.simRng.state, world.lootRng.state]).toEqual([simRng, lootRng]);
    expect([st.slotIndex, st.overhaulOptions, st.moduleOptions.length, world.refitOffer.active]).toEqual([1, [], 3, true]);
    expect(world.phase).toBe('RefitOffer');
    // Overhaul step consumed: a second Overhaul pick on the Module step installs a Module instead.
    const modulePick = st.moduleOptions[1]!; // captured before the pick: the step re-populates the cards for the crate slot
    expect(pick(world, 0, 'pick_1')).toBe(true);
    expect(p.modules).toEqual([modulePick]);
    expect(p.moduleMask).toBe(1 << REG.systemModules[modulePick].ordinal);
    expect(p.combatStats).toEqual(expect.objectContaining({ hitboxRadiusFx: WEAPON_PLANES.wpn_spread.hitboxRadiusFx }));

    // 3/3 Crate Module: the deferred crate (already consumed into the slot queue at open) resolves and the bay closes back to Playing.
    expect([st.slotIndex, st.slotQueue, st.moduleOptions.length, world.refitOffer.deferredCrateCount]).toEqual([2, ['overhaul', 'module', 'crate_module'], 3, 0]);
    expect(pick(world, 0, 'pick_2')).toBe(true);
    expect(p.modules).toHaveLength(2);
    expect(new Set(p.modules).size).toBe(2);
    expect([world.refitOffer.deferredCrateCount, world.refitOffer.active, world.phase]).toEqual([0, false, 'Playing']);
    expect(st.slotIndex).toBe(3);
    // Closed bay: every further command is rejected without mutation.
    const closed = computeStateHash(world);
    expect(pick(world, 0, 'pick_0')).toBe(false);
    expect(pick(world, 0, 'reroll')).toBe(false);
    expect(computeStateHash(world)).toBe(closed);
    // S2 keeps the build: 1 Overhaul + 2 Modules, 1 launch reroll untouched.
    expect([p.upgradeMask, p.modules.length, p.moduleRerollsRemaining]).toEqual([1, 2, 1]);
  });

  it('a real mastered S1 → S2 campaign opens exactly one bay per cleared non-final stage and banks the picks replay-safely', { timeout: 60_000 }, () => {
    const result = runCampaignBot({ style: 'mastered', seed: 20_261_001, startSectorId: S1, maxSectorIndex: 1, p1WeaponId: 'wpn_spread' });
    const world = result.world;
    expect(result.sectors.map((s) => [s.sectorId, s.bossDefeated, s.bossTimedOut])).toEqual([
      ['sec_1_emerald_foothills', true, false],
      ['sec_2_azure_armada', true, false],
    ]);
    // Only S1 (non-final) opens a bay; S2 is the final stage of this run → Victory with no modal.
    expect([world.phase, world.refitOffer.pickIndex, world.refitOffer.active]).toEqual(['Victory', 1, false]);
    // v0.9 g1 (8-Module cadence): the S1 Zeppelin drops a medal cache, not a crate, so the S1 bay is [Overhaul, Module].
    expect(CORE_REFIT_SCHEDULE[0]!.zeppelinCrateModule).toBe(false);
    expect(result.draftCommands).toEqual([
      { atTick: expect.any(Number), pilot: 0, action: 'pick_0' },
      { atTick: expect.any(Number), pilot: 0, action: 'pick_0' },
    ]);
    const p = world.players[0];
    expect(p.upgradeMask).toBe(1);
    expect(p.modules).toHaveLength(1);
    // 2 Full Dismantles → the launch reroll (1) grew by +1 each, capped at 3.
    expect([world.economy.fullDismantles, p.moduleRerollsRemaining]).toEqual([2, MAX_MODULE_REROLLS]);
  });

  it('S6: the Zeppelin crate opens its Module bay immediately on pickup (deferCrateToPostBoss: false) and the S6 boss goes straight to Victory', () => {
    const world = liveWorld({ sectorId: S6 });
    expect(CORE_REFIT_SCHEDULE[5]).toMatchObject({ postBossSlots: [], deferCrateToPostBoss: false });
    expect([world.timeline.sectorIndex, world.rules.maxSectorIndex]).toEqual([5, 5]);
    const p = world.players[0];
    const zeppelin = spawnZeppelin(world);
    dropZeppelinCrate(world, zeppelin);
    collectCrate(world);
    // Immediate crate-only bay, mid-stage, before any boss.
    expect([world.phase, world.refitOffer.active, world.refitOffer.deferredCrateCount, world.refitOffer.pickIndex]).toEqual(['RefitOffer', true, 0, 1]);
    expect(queues(world)).toEqual([['crate_module'], []]);
    expect(getEvents(world.events).some((e) => e.type === 'retrofit_offer_opened')).toBe(true);
    expect(pick(world, 0, 'reroll')).toBe(true); // Module cards do offer the per-pilot reroll
    expect(p.moduleRerollsRemaining).toBe(0);
    expect(pick(world, 0, 'pick_0')).toBe(true);
    expect([world.phase, p.modules.length, p.upgradeMask]).toEqual(['Playing', 1, 0]);
    // S6 boss defeat → Victory, never a post-boss modal.
    forceStageEnd(world);
    expect([world.phase, world.refitOffer.pickIndex, world.refitOffer.active]).toEqual(['Victory', 1, false]);
    expect(p.modules).toHaveLength(1);
  });

  it('a crate still on the field at the boss defeat is auto-vacuumed into the bay (victory-grace magnet or the advanceSector sweep)', () => {
    for (const mode of ['vacuum', 'sweep'] as const) {
      const world = liveWorld({ maxSectorIndex: 1, weapons: ['wpn_spread', 'wpn_beam'] });
      const zeppelin = spawnZeppelin(world, mode === 'vacuum' ? 60_000 : PLAYFIELD_H_FX - 2_048);
      dropZeppelinCrate(world, zeppelin);
      expect(crateOnField(world)).not.toBeNull();
      world.boss.active = true;
      world.boss.bossId = 'boss_s1_colossus';
      world.boss.defeated = true;
      world.boss.timedOut = false;
      if (mode === 'vacuum') {
        // Enter the real 180t victory dance: pickups vacuum toward the nearest Alive pilot.
        world.timeline.sectorClearInvuln = true;
        world.timeline.sectorClearGraceTicks = 180;
        for (let t = 0; t < 180; t++) stepWorld(world, 0, 0, REG, { maxSectorIndex: 1 });
      } else {
        // No victory dance to vacuum through (1t hand-off): only the advanceSector sweep can bank the crate.
        world.timeline.sectorClearGraceTicks = 1;
        stepWorld(world, 0, 0, REG, { maxSectorIndex: 1 });
      }
      expect([world.timeline.sectorIndex, world.phase, world.refitOffer.active]).toEqual([1, 'RefitOffer', true]);
      expect(queues(world)).toEqual([['overhaul', 'module', 'crate_module'], ['overhaul', 'module', 'crate_module']]);
      expect(crateOnField(world)).toBeNull();
      expect(world.refitOffer.deferredCrateCount).toBe(0); // consumed into the slot queue
    }
  });
});

describe('Refit Bay — Classic 10-stage cadence (9 short pauses)', () => {
  it('a real Classic Stage 1 → 3 run pauses after every cleared stage: no-boss Stage 1 (stageClearedCleanly) → Overhaul, Stage 2 → Module, Stage 3 → Overhaul', { timeout: 60_000 }, () => {
    const result = runCampaignBot({ style: 'mastered', seed: 20_261_101, startSectorId: 'classic_s1', maxSectorIndex: 2, p1WeaponId: 'wpn_spread' });
    const world = result.world;
    expect([world.rules.campaignMode, world.phase, world.refitOffer.pickIndex]).toEqual(['classic', 'Victory', 2]);
    expect(result.sectors.map((s) => [s.sectorId, s.bossDefeated, s.bossTimedOut])).toEqual([
      ['classic_s1', false, false], // Stage 1 has no end boss: cleared cleanly on completion
      ['classic_s2', true, false],
      ['classic_s3', true, false],
    ]);
    expect(CLASSIC_REFIT_SCHEDULE[0]).toMatchObject({ postBossSlots: ['overhaul'], refitTrigger: 'stage_cleared_cleanly', hasEndBoss: false });
    // Two pauses (C1, C2), each Overhaul/Module + the authored Zeppelin crate; C3 is final → no third pause.
    expect(result.draftCommands.length).toBeGreaterThanOrEqual(2);
    expect(result.draftCommands.length).toBeLessThanOrEqual(4);
    expect(result.draftCommands.every((c) => c.pilot === 0)).toBe(true);
    const p = world.players[0];
    expect(p.upgradeMask).toBe(1); // exactly one Overhaul pause (C1)
    expect(p.modules.length).toBe(result.draftCommands.length - 1);
    expect(world.refitOffer.active).toBe(false);
  });

  it('every Classic stage resolves its schedule slot through the live engine: odd → Overhaul, even → Module, C10 → Victory with no bay', () => {
    expect(CLASSIC_REFIT_SCHEDULE).toHaveLength(10);
    for (let index = 0; index < 10; index++) {
      const sectorId = CLASSIC_REFIT_SCHEDULE[index]!.sectorId;
      const world = liveWorld({ sectorId, maxSectorIndex: 9 });
      expect([world.rules.campaignMode, world.timeline.sectorIndex]).toEqual(['classic', index]);
      if (index === 9) {
        forceStageEnd(world, 'clean', 9);
        expect([world.phase, world.refitOffer.pickIndex, world.refitOffer.active]).toEqual(['Victory', 0, false]);
        continue;
      }
      forceStageEnd(world, 'clean', 9);
      expect([world.timeline.sectorIndex, world.phase, world.refitOffer.sectorIndex, world.refitOffer.pickIndex], sectorId).toEqual([index + 1, 'RefitOffer', index, 1]);
      expect(queues(world), sectorId).toEqual([[index % 2 === 0 ? 'overhaul' : 'module'], []]);
      expect(pickRefitOfferForBot(world, REG), sectorId).toHaveLength(1);
      expect([world.phase, world.players[0].upgradeMask !== 0 ? 'overhaul' : 'module'], sectorId).toEqual([
        'Playing',
        index % 2 === 0 ? 'overhaul' : 'module',
      ]);
    }
  });
});

describe('Refit Bay — missable Zeppelin crate (zero queue-on-escape)', () => {
  it('an escaped Zeppelin never queues a crate: the post-boss bay offers exactly [Overhaul → Module]', () => {
    const world = liveWorld({ maxSectorIndex: 1 });
    const zeppelin = spawnZeppelin(world, 20_000);
    // Hover (420t for supply craft) then leave the field alive.
    let ticks = 0;
    while (zeppelin.active && ticks < 1_200) {
      stepWorld(world, 0, 0, REG, { maxSectorIndex: 1 });
      ticks += 1;
    }
    expect(zeppelin.active).toBe(false);
    expect(zeppelin.hpSub).toBeGreaterThan(0);
    expect(crateOnField(world)).toBeNull();
    expect([world.refitOffer.deferredCrateCount, world.refitOffer.active, world.refitOffer.pickIndex]).toEqual([0, false, 0]);
    forceStageEnd(world);
    expect(queues(world)).toEqual([['overhaul', 'module'], []]);
    expect(world.refitOffer.deferredCrateCount).toBe(0);
  });

  it('a crate that falls off-screen is permanently lost (freed, never queued)', () => {
    const world = liveWorld({ maxSectorIndex: 1 });
    const p = world.players[0];
    p.x = 2_048; // keep the pilot away from the falling crate
    const zeppelin = spawnZeppelin(world, PLAYFIELD_H_FX - 1_024);
    dropZeppelinCrate(world, zeppelin);
    const crate = crateOnField(world)!;
    expect(crate).not.toBeNull();
    crate.y = PLAYFIELD_H_FX + 5_000; // past the 16 px off-screen margin
    stepWorld(world, 0, 0, REG, { maxSectorIndex: 1 });
    expect(crate.active).toBe(false);
    expect(crateOnField(world)).toBeNull();
    expect([world.refitOffer.deferredCrateCount, world.refitOffer.active]).toEqual([0, false]);
    forceStageEnd(world);
    expect(queues(world)).toEqual([['overhaul', 'module'], []]);
  });

  it('an S1–S5 boss timeout preserves an already-collected crate into that stage\'s bay (and still redeploys a benched co-op pilot)', () => {
    const world = liveWorld({ maxSectorIndex: 1, weapons: ['wpn_spread', 'wpn_beam'] });
    const zeppelin = spawnZeppelin(world);
    dropZeppelinCrate(world, zeppelin);
    collectCrate(world);
    expect(world.refitOffer.deferredCrateCount).toBe(1);
    world.players[1].lives = 0;
    world.players[1].status = 'SittingOut';
    forceStageEnd(world, 'timeout');
    expect([world.timeline.sectorIndex, world.phase]).toEqual([1, 'RefitOffer']);
    // The benched P2 is redeployed before the bay opens, so it draws the full queue as well.
    expect([world.players[1].status, world.players[1].lives]).toEqual(['Alive', 1]);
    expect(queues(world)).toEqual([['overhaul', 'module', 'crate_module'], ['overhaul', 'module', 'crate_module']]);
    expect(world.refitOffer.deferredCrateCount).toBe(0);
    expect(pickRefitOfferForBot(world, REG)).toHaveLength(6);
    expect(world.players.map((pl) => pl.modules.length)).toEqual([2, 2]);
  });

  it('Threat 4 disables Zeppelin crates: the Zeppelin drops a 5-medal cache instead and the bay has no crate slot', () => {
    for (const threatRank of [4, 5]) {
      const world = liveWorld({ maxSectorIndex: 1, threatRank });
      expect(REG.threatRanks[threatRank]!.zeppelinCratesEnabled).toBe(false);
      const zeppelin = spawnZeppelin(world);
      zeppelin.hpSub = 0;
      stepWorld(world, 0, 0, REG, { maxSectorIndex: 1 });
      expect(crateOnField(world)).toBeNull();
      expect(world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal_cache')).toHaveLength(0);
      expect(world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal')).toHaveLength(5);
      forceStageEnd(world);
      expect(queues(world)).toEqual([['overhaul', 'module'], []]);
    }
  });
});

describe('Refit Bay — Threat 5 scarcity & Arcade Pure', () => {
  it('Threat 5 offers 2 Module cards: pick_2 is rejected with zero mutation, pick_1 installs', () => {
    const world = liveWorld({ threatRank: 5 });
    expect(openCrateBay(world, 0, 5, false)).toBe(true);
    const st = world.refitOffer.pilots[0];
    expect(st.moduleOptions).toHaveLength(2);
    expect(st.moduleOptions).toEqual(buildModuleOffer(world.runSeed, world.refitOffer.pickIndex, 0, 0, 0, 'wpn_spread', 0, 2, REG));
    const second = st.moduleOptions[1]!;
    const before = computeStateHash(world);
    expect(pick(world, 0, 'pick_2')).toBe(false);
    expect(computeStateHash(world)).toBe(before);
    expect(pick(world, 0, 'pick_1')).toBe(true);
    expect([world.players[0].modules, world.phase]).toEqual([[second], 'Playing']);
  });

  it('Arcade Pure opens 0 Refit modals across a real S1 → S2 campaign (0 picks, 0 Overhauls, 0 Modules, 0 rerolls) and Zeppelins drop medal caches', { timeout: 60_000 }, () => {
    const result = runCampaignBot({ style: 'mastered', seed: 20_261_001, startSectorId: S1, maxSectorIndex: 1, p1WeaponId: 'wpn_spread', arcadePure: true });
    const world = result.world;
    expect([world.rules.arcadePure, world.phase, world.refitOffer.pickIndex, world.refitOffer.active]).toEqual([true, 'Victory', 0, false]);
    expect(result.draftCommands).toEqual([]);
    expect(world.players[0]).toMatchObject({ upgradeMask: 0, modules: [], moduleMask: 0, moduleRerollsRemaining: 0 });
    expect(world.economy.fullDismantles).toBeGreaterThanOrEqual(1); // Full Dismantles still happen; they just pay no reroll in Pure

    const pure = liveWorld({ arcadePure: true, maxSectorIndex: 1 });
    const zeppelin = spawnZeppelin(pure);
    zeppelin.hpSub = 0;
    stepWorld(pure, 0, 0, REG, { maxSectorIndex: 1 });
    expect(crateOnField(pure)).toBeNull();
    expect(pure.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal')).toHaveLength(5);
    // The S1 → S2 hand-off (the one bay a non-Pure run opens) stays out: no modal, straight into S2.
    forceStageEnd(pure);
    expect([pure.timeline.sectorIndex, pure.phase, pure.refitOffer.pickIndex, pure.refitOffer.active]).toEqual([1, 'Playing', 0, false]);
  });
});

describe('Tick-0 Doctrine Kits & Boss Practice "My Last Build"', () => {
  /** One authentic kit per plane (the first of its 3 kits in `DOCTRINE_KIT_ORDER`). */
  const KIT_FOR: Readonly<Record<WeaponId, DoctrineKitId>> = {
    wpn_seeker: 'kit_seeker_macross',
    wpn_beam: 'kit_beam_arc',
    wpn_spread: 'kit_spread_flak',
    wpn_flamer: 'kit_flamer_hydra',
    wpn_flame: 'kit_flame_napalm',
  };

  it('a Drop-In Doctrine Kit injects the par build at tick 0 with 0 modals; Threat 4–5 clamps the injected Module count to the sector index', () => {
    for (const weaponId of ALL_WEAPONS) {
      const kitId = KIT_FOR[weaponId];
      const kit = DOCTRINE_KITS[kitId];
      expect(kit.weaponId).toBe(weaponId);
      const sectorIndex = 3; // S4: par 5 / 3 / 4 (v0.9 g1: Modules 5 → 4)
      const par = PAR_BUILD_BY_SECTOR[sectorIndex]!;
      expect(par).toEqual({ parWeaponLevel: 5, parOverhaulCount: 3, parModuleCount: 4 });
      const world = liveWorld({
        sectorId: 'sec_4_scorched_dune',
        weapons: [weaponId, null],
        runKind: 'drop_in',
        startWeaponLevel: 6,
        doctrineKits: [kitId, null],
      });
      const p = world.players[0];
      expect([world.phase, world.refitOffer.active, world.refitOffer.pickIndex, world.tick]).toEqual(['Playing', false, 0, 0]);
      let expectedMask = 0;
      for (let i = 0; i < par.parOverhaulCount; i++) expectedMask |= 1 << kit.overhaulBitOrder[i]!;
      expect(p.upgradeMask).toBe(expectedMask);
      const eligible = kit.moduleOrder.filter((id) => isModuleEligibleForPlane(id, weaponId));
      expect(p.modules).toEqual(eligible.slice(0, par.parModuleCount));
      expect(p.moduleRerollsRemaining).toBe(1);
      expect(p.weaponLevel).toBe(6);
      for (const threatRank of [4, 5]) {
        const clamped = liveWorld({
          sectorId: 'sec_4_scorched_dune',
          weapons: [weaponId, null],
          runKind: 'drop_in',
          threatRank,
          doctrineKits: [kitId, null],
        });
        const cp = clamped.players[0];
        expect([clamped.phase, clamped.refitOffer.active, cp.upgradeMask]).toEqual(['Playing', false, expectedMask]);
        expect(cp.modules).toEqual(eligible.slice(0, Math.min(par.parModuleCount, sectorIndex)));
        expect(cp.modules.length).toBeLessThan(par.parModuleCount);
      }
      // A kit for another plane is ignored at injection: never a modal, never a crash.
      const foreign = DOCTRINE_KIT_ORDER.find((id) => DOCTRINE_KITS[id].weaponId !== weaponId)!;
      const foreignWorld = liveWorld({ sectorId: 'sec_4_scorched_dune', weapons: [weaponId, null], runKind: 'drop_in', doctrineKits: [foreign, null] });
      expect([foreignWorld.players[0].upgradeMask, foreignWorld.players[0].modules.length]).toEqual([0, 0]);
    }
  });

  it('Boss Practice "My Last Build" wins over the kit, clamps the level to maxWeaponLevel and never opens a bay', () => {
    const snapshot: PracticeBuildSnapshot = { weaponId: 'wpn_flamer', weaponLevel: 6, upgradeMask: 0b111, modules: ['sys_ord_bay_expansion', 'sys_util_medal_tractor'] };
    const world = liveWorld({
      sectorId: 'sec_3_foundry_rail',
      weapons: ['wpn_flamer', 'wpn_beam'],
      runKind: 'boss_practice',
      rules: { maxWeaponLevel: 3, practicePhase: 2, practiceBossId: 'boss_s3_rail_fortress' },
      doctrineKits: ['kit_flamer_dragon', 'kit_beam_rail'],
      practiceSnapshot: [snapshot, { ...snapshot, weaponId: 'wpn_beam', modules: ['sys_cap_graze_radar'] }],
    });
    expect([world.phase, world.refitOffer.active, world.refitOffer.pickIndex, world.rules.rewardsEnabled, world.rules.practicePhase, world.rules.maxWeaponLevel]).toEqual([
      'Playing', false, 0, false, 2, 3,
    ]);
    const [p1, p2] = world.players;
    // Snapshot over kit: the kit's bit order never leaks in.
    expect([p1.upgradeMask, p1.modules, p1.weaponLevel]).toEqual([0b111, snapshot.modules, 3]);
    expect([p2.upgradeMask, p2.modules, p2.weaponLevel]).toEqual([0b111, ['sys_cap_graze_radar'], 3]);
    expect(p1.combatStats.maxBombs).toBe(WEAPON_PLANES.wpn_flamer.maxBombs + 1); // Ordnance Rack re-derives the stats
    expect(p2.combatStats.grazeRadiusFx).toBe(WEAPON_PLANES.wpn_beam.grazeRadiusFx + 1_536); // Graze Radar (+6 px since v0.9 g1)
    // A snapshot for another plane is skipped (the pilot keeps the kit instead).
    const mixed = liveWorld({
      weapons: ['wpn_beam', null],
      runKind: 'boss_practice',
      doctrineKits: ['kit_beam_arc', null],
      practiceSnapshot: [{ ...snapshot, weaponId: 'wpn_flamer' }, null],
    });
    const kit = DOCTRINE_KITS.kit_beam_arc;
    let kitMask = 0;
    for (let i = 0; i < PAR_BUILD_BY_SECTOR[0]!.parOverhaulCount; i++) kitMask |= 1 << kit.overhaulBitOrder[i]!;
    expect([mixed.players[0].upgradeMask, mixed.players[0].modules.length]).toEqual([kitMask, 0]); // S1 par: 0 Overhauls, 0 Modules
  });
});

/* ------------------------------------------------------------------ */
/* Live Overhauls & System Modules                                     */
/* ------------------------------------------------------------------ */

function nonBoss(world: WorldState, x: number, y: number, hpSub = 400_000, radiusFx = 2_048): EnemySlot {
  const idx = allocEnemy(world);
  expect(idx).not.toBe(-1);
  const e = world.pools.enemies[idx]!;
  e.enemyId = null;
  e.layer = 'air';
  e.x = x;
  e.y = y;
  e.hpSub = hpSub;
  e.maxHpSub = hpSub;
  e.armorBps = 0;
  e.radiusFx = radiusFx;
  e.shutterOpen = true;
  return e;
}

function ordnance(world: WorldState, x: number, y: number): EnemyBulletSlot {
  const idx = allocEnemyBullet(world);
  expect(idx).not.toBe(-1);
  const b = world.pools.enemyBullets[idx]!;
  b.x = x;
  b.y = y;
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = 512;
  b.maxAgeTicks = 600;
  b.ordnanceKind = 'missile';
  b.hpSub = 1_000;
  b.maxHpSub = 1_000;
  return b;
}

/** Fires live for `ticks` ticks against the boss part above the pilot; tracks the Overhaul primitives seen. */
function fireLive(world: WorldState, ticks: number): { children: boolean; anchors: boolean; orbiters: boolean; maxShots: number; maxAnchors: number; maxOrbiters: number } {
  const p = world.players[0];
  p.x = 68_608; // 268 px
  p.y = 60_000;
  p.iFrames = 100_000; // keep the fixture pilot alive; weapons are unaffected by i-frames
  const seen = { children: false, anchors: false, orbiters: false, maxShots: 0, maxAnchors: 0, maxOrbiters: 0 };
  for (let t = 0; t < ticks; t++) {
    stepWorld(world, INPUT_BIT.FIRE, 0, REG, { maxSectorIndex: world.rules.maxSectorIndex });
    let shots = 0;
    let anchors = 0;
    let orbiters = 0;
    for (const s of world.pools.playerShots) {
      if (!s.active || s.pilot !== 0) continue;
      shots += 1;
      if (s.genDepth === 1) seen.children = true;
      if (s.shotBehavior === SHOT_BEHAVIOR.ANCHOR) {
        anchors += 1;
        seen.anchors = true;
      }
      if (s.shotBehavior === SHOT_BEHAVIOR.ORBIT) {
        orbiters += 1;
        seen.orbiters = true;
      }
      expect(s.hitUids.length).toBeLessThanOrEqual(8);
    }
    seen.maxShots = Math.max(seen.maxShots, shots);
    seen.maxAnchors = Math.max(seen.maxAnchors, anchors);
    seen.maxOrbiters = Math.max(seen.maxOrbiters, orbiters);
  }
  return seen;
}

/**
 * A static boss part in a reserved slot (real `bossPartId`: pierce stops on it, Overhaul shards deal 0)
 * parked above the pilot so every plane's straight shots connect regardless of boss AI motion.
 */
function bossPartAbove(world: WorldState, x: number, y: number): EnemySlot {
  const idx = allocBossEnemy(world);
  expect(idx).not.toBe(-1);
  const e = world.pools.enemies[idx]!;
  e.bossPartId = 'boss_s1_colossus_turret_fl';
  e.layer = 'ground';
  e.x = x;
  e.y = y;
  e.hpSub = 2_000_000;
  e.maxHpSub = 2_000_000;
  e.armorBps = 0;
  e.radiusFx = 3_072;
  e.shutterOpen = true;
  return e;
}

describe('Live Overhauls & System Modules across all 5 planes', () => {
  it.each(ALL_WEAPONS)('%s: Overhaul family 0 Capstone fires live through stepWorld with bounded N1 / N2 / N3 primitives', (weaponId) => {
    const world = liveWorld({ weapons: [weaponId, null], startWeaponLevel: 6 });
    const p = world.players[0];
    p.upgradeMask = FAMILY0_MASK;
    // `fireLive` parks the pilot at 268 px, which the playfield clamp holds at 253 px (64_768): the boss part sits
    // straight ahead of that x and the non-boss foe 20 px beside the flight path, so it feeds N1 proxy fuses /
    // N3 orbiters without shielding the boss part (the v0.9 Lv 6 Shrike inner fan is tight enough to be stopped
    // by a foe parked in front of the pilot).
    const bossPart = bossPartAbove(world, 64_768, 30_000);
    nonBoss(world, 59_648, 50_000);
    const seen = fireLive(world, 150);
    expect(seen.maxShots, weaponId).toBeGreaterThan(0);
    expect(seen.maxShots).toBeLessThanOrEqual(1_024);
    expect(seen.maxAnchors).toBeLessThanOrEqual(4);
    expect(seen.maxOrbiters).toBeLessThanOrEqual(6);
    expect(bossPart.hpSub, `${weaponId} boss damage`).toBeLessThan(bossPart.maxHpSub);
    // The Capstone of each plane's family 0 is an N1 / N2 / N3 card: the matching primitive must appear live.
    const expected: Record<WeaponId, 'children' | 'anchors' | 'orbiters'> = {
      wpn_spread: 'children', // Cluster Barrage (PROXY | TIMER fuse)
      wpn_flame: 'anchors', // Wildfire Furnace (N2 anchors)
      wpn_beam: 'children', // Rail Cannon slug is a primary; the Beam family 0 spawns no child — asserted below via shots only
      wpn_seeker: 'children', // MIRV Circus (N1 proxy split)
      wpn_flamer: 'orbiters', // Fire-Ring Whirls (N3 orbit fireballs)
    };
    if (weaponId !== 'wpn_beam') expect(seen[expected[weaponId]], `${weaponId} ${expected[weaponId]}`).toBe(true);
    expect(p.volleyCounter).toBeGreaterThan(0);
    expect(Number.isInteger(p.cadenceAccumBps)).toBe(true);
    // Every spawned shot carried the owner's Overhaul mask (hit-time card lookups stay consistent).
    for (const s of world.pools.playerShots) if (s.active) expect(s.upgradeMask).toBe(FAMILY0_MASK);
  });

  it('every plane × Lv 1..6 fires its family-0 Capstone with finite integer shots (no NaN, hitUids ≤ 8, primitives capped)', () => {
    for (const weaponId of ALL_WEAPONS) {
      for (let level = 1; level <= MAX_WEAPON_LEVEL; level++) {
        const world = liveWorld({ weapons: [weaponId, null], startWeaponLevel: level as 1 | 2 | 3 | 4 | 5 | 6 });
        world.players[0].upgradeMask = FAMILY0_MASK;
        nonBoss(world, 68_608, 52_000);
        const seen = fireLive(world, 40);
        expect(seen.maxShots, `${weaponId} Lv${level}`).toBeGreaterThan(0);
        for (const s of world.pools.playerShots) {
          if (!s.active) continue;
          for (const v of [s.x, s.y, s.vx, s.vy, s.damageSub, s.orbitAngleAng, s.anchorTicksRemaining]) {
            expect(Number.isSafeInteger(v), `${weaponId} Lv${level}`).toBe(true);
          }
          expect(s.hitUids.length).toBeLessThanOrEqual(8);
        }
      }
    }
  });

  it('System Modules activate live: Afterburner dash, Point-Defense intercept, Tractor magnet, Graze Radar / Aegis Cell / Ordnance Rack stats, lockout & mint floors', () => {
    const world = liveWorld({ weapons: ['wpn_flamer', null] }); // Fire Shark: bomb bay + shield room
    const p = world.players[0];
    installPilotModules(p, ['sys_thruster_afterburner', 'sys_util_point_defense', 'sys_util_medal_tractor', 'sys_cap_graze_radar', 'sys_aegis_cell', 'sys_ord_bay_expansion', 'sys_aegis_fast_lockout', 'sys_aegis_quick_mint'], REG);
    const plane = WEAPON_PLANES.wpn_flamer;
    // Derived stats: every module applied together, hitbox immutable, exact 50 % focus.
    const c = p.combatStats;
    expect(c.hitboxRadiusFx).toBe(plane.hitboxRadiusFx);
    expect(c.moveSpeedFx).toBe(plane.moveSpeedFx); // none of these 8 modules moves the chassis
    expect(c.focusSpeedFx).toBe(c.moveSpeedFx >> 1);
    expect(c.grazeRadiusFx).toBe(plane.grazeRadiusFx + 1_536); // Graze Radar (v0.9 g1: +6 px)
    expect(c.maxShieldCharges).toBe(plane.maxShieldCharges + 1); // Aegis Cell
    expect(c.capacitorRateBonusBps).toBe(plane.capacitorRateBonusBps - 1_500);
    expect(c.maxBombs).toBe(plane.maxBombs + 1); // Ordnance Rack (held bombs are untouched by a plain install beyond the clamp)
    expect(c.shatterLockoutTicks).toBe(120); // Fast Lockout: 180 - 60 (v0.9 g1)
    expect(c.minRechargeTicks).toBe(1_680); // Quick Mint: 2,400 - 720 (v0.9 g1)
    expect(c.tractorRadiusFx).toBe(16_384); // Medal Tractor (v0.9 g1: 64 px)
    // Fast Lockout also carries SHATTER_CLEARS_ORDNANCE.
    expect(c.systemFlags).toBe(SYS_FLAG.SHATTER_CLEARS_ORDNANCE | SYS_FLAG.AFTERBURNER_DASH | SYS_FLAG.POINT_DEFENSE_DRONE);
    const installedFlags: readonly SystemModuleId[] = ['sys_thruster_afterburner', 'sys_util_point_defense', 'sys_util_medal_tractor', 'sys_cap_graze_radar', 'sys_aegis_cell', 'sys_ord_bay_expansion', 'sys_aegis_fast_lockout', 'sys_aegis_quick_mint'];
    expect(p.moduleMask).toBe(installedFlags.reduce((m, id) => m | (1 << REG.systemModules[id].ordinal), 0));

    // Afterburner: a fresh ACTIVE press starts a 12t dash at 2.6x speed with 0 i-frames and a 120t cooldown.
    p.iFrames = 0;
    const x0 = p.x;
    stepWorld(world, INPUT_BIT.RIGHT | INPUT_BIT.ACTIVE, 0, REG);
    const dashStep = scaleBps(c.moveSpeedFx, SYSTEM_MODULE_PARAMS.afterburnerDashSpeedBps);
    expect([p.dashTicksRemaining, p.activeCooldownTicks, p.iFrames, p.x - x0]).toEqual([
      SYSTEM_MODULE_PARAMS.afterburnerDashTicks - 1, SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks, 0, dashStep,
    ]);
    expect(dashStep).toBeGreaterThan(c.moveSpeedFx);
    expect(getEvents(world.events).some((e) => e.type === 'avionics_activated' && e.kind === 'afterburner')).toBe(true);
    // While the dash runs the stick is ignored; a second ACTIVE press inside the cooldown never restarts it.
    const x1 = p.x;
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.ACTIVE, 0, REG);
    expect([p.dashTicksRemaining, p.activeCooldownTicks, p.x - x1]).toEqual([SYSTEM_MODULE_PARAMS.afterburnerDashTicks - 2, SYSTEM_MODULE_PARAMS.afterburnerCooldownTicks - 1, dashStep]);
    for (let t = 0; t < SYSTEM_MODULE_PARAMS.afterburnerDashTicks; t++) stepWorld(world, 0, 0, REG);
    expect(p.dashTicksRemaining).toBe(0);
    expect(p.activeCooldownTicks).toBeGreaterThan(0);
    const x2 = p.x;
    stepWorld(world, INPUT_BIT.LEFT | INPUT_BIT.ACTIVE, 0, REG);
    expect([p.dashTicksRemaining, p.x - x2]).toEqual([0, -c.moveSpeedFx]); // ordinary left input, no dash inside the cooldown

    // Point-Defense Drone: an ordnance round within 96 px is intercepted by an `isInterceptor` dart.
    p.droneCooldownTicks = 0;
    p.x = 68_608;
    p.y = 60_000;
    const missile = ordnance(world, p.x + 4_096, p.y);
    let dart: (typeof world.pools.playerShots)[number] | undefined;
    for (let t = 0; t < 6 && missile.active; t++) {
      stepWorld(world, 0, 0, REG);
      dart ??= world.pools.playerShots.find((s) => s.active && s.isInterceptor);
    }
    expect(dart).toBeDefined();
    expect([dart!.ordnanceBreaker, dart!.damageSub > 0]).toEqual([true, true]);
    expect(missile.active).toBe(false);
    expect(p.droneCooldownTicks).toBeGreaterThan(0);
    // Standard bullets are never targets: the drone stays silent next to a plain orb.
    p.droneCooldownTicks = 0;
    const orb = ordnance(world, p.x + 2_048, p.y);
    orb.ordnanceKind = 'none';
    orb.hpSub = 0;
    orb.maxHpSub = 0;
    stepWorld(world, 0, 0, REG);
    expect(world.pools.playerShots.some((s) => s.active && s.isInterceptor)).toBe(false);
    expect(orb.active).toBe(true);
    orb.active = false;

    // Tractor Array: a medal 40 px away is magnetized and pulled toward the pilot until collected.
    // Keep pilot mid-field so `p.x + 40 px` stays strictly inside R2's [8, 262] px pickup spawn X clamp.
    p.x = 34_560;
    spawnPickup(world, 'medal', p.x + 10_240, p.y, 0);
    const medal = world.pools.pickups.find((pk) => pk.active && pk.kind === 'medal')!;
    stepWorld(world, 0, 0, REG);
    expect(medal.magnetizedBy).toBe(0); // magnetized on the first tick, pulled from the next one on
    stepWorld(world, 0, 0, REG);
    expect(medal.x).toBeLessThan(p.x + 10_240);
    for (let t = 0; t < 4 && medal.active; t++) stepWorld(world, 0, 0, REG);
    expect(medal.active).toBe(false);
    expect(world.economy.rawMedalsCollected).toBe(1);
  });

  it('bomb modules fire live: Napalm Barrage pools, Shrapnel shards and the EMP Harvester payout (0 boss damage)', () => {
    const world = liveWorld({ weapons: ['wpn_flamer', null] });
    const p = world.players[0];
    installPilotModules(p, ['sys_ord_napalm_barrage', 'sys_ord_shrapnel_burst', 'sys_ord_score_emp'], REG);
    spawnBoss(world, 'boss_s1_colossus', REG);
    world.boss.entryRemainingTicks = 0;
    for (const part of world.pools.enemies.slice(0, BOSS_RESERVED_SLOTS)) if (part.active) part.x = p.x;
    world.boss.x = p.x;
    // 6 bullets + 2 ordnance rounds inside the blast: the EMP Harvester pays +150 Score each (cap 50), 0 Capacitor.
    for (let i = 0; i < 6; i++) {
      const idx = allocEnemyBullet(world);
      const b = world.pools.enemyBullets[idx]!;
      b.x = p.x + i * 512;
      b.y = p.y - 4_096;
      b.maxAgeTicks = 600;
    }
    ordnance(world, p.x - 2_048, p.y - 2_048);
    ordnance(world, p.x + 2_048, p.y - 2_048);
    const scoreBefore = world.economy.score;
    const mult = 1 + (world.economy.medalChainBps + world.economy.grazeMomentumBps - world.economy.shatterDebtBps) / 10_000;
    p.shieldCharges = 0;
    p.capacitorGauge = 0;
    expect(p.bombs).toBe(WEAPON_PLANES.wpn_flamer.startBombs);
    const bossHpAtLaunch = world.pools.enemies.slice(0, BOSS_RESERVED_SLOTS).reduce((n, e) => n + e.hpSub, 0);
    // BOMB launches on the press and detonates on the release (hold 0 → instant blast).
    stepWorld(world, INPUT_BIT.BOMB, 0, REG);
    expect(p.stats.bombsUsed).toBe(1);
    expect(p.bombHolding).toBe(true);
    // The launch tick's trickle (Step 3) runs before the launch i-frames land (Step 6): nothing may be
    // credited from here on while the bomb i-frames hold, even with room in the gauge.
    const gaugeAtLaunch = p.capacitorGauge;
    stepWorld(world, 0, 0, REG);
    expect(p.bombHolding).toBe(false);
    expect(getEvents(world.events).some((e) => e.type === 'bomb_detonated' && e.kind === 'score_emp')).toBe(true);
    expect(world.pools.enemyBullets.filter((b) => b.active)).toHaveLength(0);
    expect(world.economy.score - scoreBefore).toBe(Math.trunc(8 * SYSTEM_MODULE_PARAMS.scoreEmpPerBullet * mult));
    expect(p.iFrames).toBeGreaterThan(0);
    expect(p.capacitorGauge).toBe(gaugeAtLaunch);
    // The blast itself spent at most the shared per-boss bomb budget on the parked boss parts.
    const bossHpAfterBlast = world.pools.enemies.slice(0, BOSS_RESERVED_SLOTS).reduce((n, e) => n + e.hpSub, 0);
    expect(bossHpAtLaunch - bossHpAfterBlast).toBeLessThanOrEqual(world.boss.bombDamageCapSub);
    // 4 ground napalm pools (180t) + 12 non-boss shrapnel shards, neither touching boss parts.
    const pools = world.pools.hazards.filter((h) => h.active && h.kind === 'napalm');
    expect(pools).toHaveLength(SYSTEM_MODULE_PARAMS.napalmPoolCount);
    for (const h of pools) expect([h.remainingTicks, h.radiusFx]).toEqual([SYSTEM_MODULE_PARAMS.napalmPoolTicks, SYSTEM_MODULE_PARAMS.napalmPoolRadiusFx]);
    const shards = world.pools.playerShots.filter((s) => s.active && s.isBombShrapnel);
    expect(shards).toHaveLength(SYSTEM_MODULE_PARAMS.shrapnelShardCount);
    for (const s of shards) expect(s.isShrapnel).toBe(true);
    for (let t = 0; t < 30; t++) stepWorld(world, 0, 0, REG);
    const bossHpAfter = world.pools.enemies.slice(0, BOSS_RESERVED_SLOTS).reduce((n, e) => n + e.hpSub, 0);
    expect(bossHpAfterBlast - bossHpAfter).toBe(0);
  });

  it('8-bay inline SWAP: pick → pendingSwapModuleId, swap_N re-derives stats & clamps held shields/bombs, swap_cancel / swap_skip', () => {
    const world = liveWorld({ weapons: ['wpn_beam', null] }); // Prism Lancer: 1 shield, 2-bomb bay
    const p = world.players[0];
    const eight: readonly SystemModuleId[] = ['sys_aegis_cell', 'sys_ord_bay_expansion', 'sys_thruster_overdrive', 'sys_cap_graze_radar', 'sys_util_ace_telemetry', 'sys_cap_graze_siphon', 'sys_cap_kill_surge', 'sys_thruster_stabilizers'];
    installPilotModules(p, eight, REG);
    expect(p.modules).toHaveLength(MAX_MODULE_BAYS);
    const plane = WEAPON_PLANES.wpn_beam;
    expect([p.combatStats.maxShieldCharges, p.combatStats.maxBombs, p.combatStats.moveSpeedFx]).toEqual([plane.maxShieldCharges + 1, plane.maxBombs + 1, (plane.moveSpeedFx * 12_300) / 10_000 & ~1]); // Vector + Stabilizers +23% (v0.9 g1)
    p.shieldCharges = 2; // held at the Aegis Cell ceiling
    p.bombs = plane.maxBombs + 1; // held at the Ordnance Rack ceiling
    expect(openCrateBay(world, 0, 0, false)).toBe(true);
    const st = world.refitOffer.pilots[0];
    expect(st.slotQueue).toEqual(['crate_module']);
    const pending = st.moduleOptions[1]!;
    expect(pick(world, 0, 'pick_1')).toBe(true);
    expect(st.pendingSwapModuleId).toBe(pending); // all 8 bays full → inline SWAP, slot NOT consumed
    expect(st.slotIndex).toBe(0);
    expect(p.modules).toHaveLength(MAX_MODULE_BAYS);
    expect(pick(world, 0, 'pick_0')).toBe(false); // only swap_* commands are legal inside a SWAP
    expect(pick(world, 0, 'reroll')).toBe(false);
    expect(pick(world, 0, 'swap_8' as DraftCommand['action'])).toBe(false);
    expect(pick(world, 0, 'swap_cancel')).toBe(true);
    expect(st.pendingSwapModuleId).toBeNull();
    expect(st.slotIndex).toBe(0); // cancel keeps the pilot on the crate step
    expect(p.modules).toHaveLength(MAX_MODULE_BAYS);
    // Re-enter the SWAP and swap the Aegis Cell (bay 0) out: stats re-derive and the held shield clamps 2 → 1.
    expect(pick(world, 0, 'pick_1')).toBe(true);
    expect(pick(world, 0, 'swap_0')).toBe(true);
    expect(p.modules[0]).toBe(pending);
    expect(p.modules).toHaveLength(MAX_MODULE_BAYS);
    expect(new Set(p.modules).size).toBe(MAX_MODULE_BAYS);
    expect([p.combatStats.maxShieldCharges, p.shieldCharges]).toEqual([plane.maxShieldCharges, plane.maxShieldCharges]);
    expect([p.combatStats.capacitorRateBonusBps, p.combatStats.maxBombs, p.bombs]).toEqual([plane.capacitorRateBonusBps, plane.maxBombs + 1, plane.maxBombs + 1]);
    expect([world.refitOffer.active, world.phase]).toEqual([false, 'Playing']);
    // swap_skip forfeits the crate pick and advances cleanly.
    expect(openCrateBay(world, 0, 0, false)).toBe(true);
    expect(pick(world, 0, 'pick_0')).toBe(true);
    expect(world.refitOffer.pilots[0].pendingSwapModuleId).not.toBeNull();
    expect(pick(world, 0, 'swap_skip')).toBe(true);
    expect([world.refitOffer.active, world.phase]).toEqual([false, 'Playing']);
    expect(p.modules).toHaveLength(MAX_MODULE_BAYS);
    // Chassis eligibility holds on the live offer pool: the Wasp never sees Ordnance, the Bulwark never sees Aegis Cell.
    for (let i = 0; i < 40; i++) {
      expect(buildModuleOffer(world.runSeed, i, 0, 0, 0, 'wpn_seeker', 0, 3, REG).some((id) => id.startsWith('sys_ord_'))).toBe(false);
      expect(buildModuleOffer(world.runSeed, i, 0, 0, 0, 'wpn_flame', 0, 3, REG).includes('sys_aegis_cell')).toBe(false);
    }
    expect(SYSTEM_MODULE_ORDER).toHaveLength(18);
  });

  it('per-pilot Module reroll isolation (E1) and the Full Dismantle +1 team credit capped at 3 (0 in Arcade Pure)', () => {
    const world = liveWorld({ weapons: ['wpn_spread', 'wpn_flame'] });
    expect(openCrateBay(world, 0, 0, false)).toBe(true);
    const [st0, st1] = world.refitOffer.pilots;
    const [p0, p1] = world.players;
    expect([p0.moduleRerollsRemaining, p1.moduleRerollsRemaining]).toEqual([1, 1]);
    const p1OptionsBefore = [...st1.moduleOptions];
    const p0OptionsBefore = [...st0.moduleOptions];
    expect(pick(world, 0, 'reroll')).toBe(true);
    expect([p0.moduleRerollsRemaining, p1.moduleRerollsRemaining]).toEqual([0, 1]);
    expect(st0.moduleRerollCount).toBe(1);
    expect(st1.moduleRerollCount).toBe(0);
    expect(st1.moduleOptions).toEqual(p1OptionsBefore); // P1's cards are untouched
    expect(st0.moduleOptions).not.toEqual(p0OptionsBefore); // new sub-stream
    expect(st0.moduleOptions).toEqual(buildModuleOffer(world.runSeed, world.refitOffer.pickIndex, 0, 0, 1, 'wpn_spread', 0, 3, REG));
    const hash = computeStateHash(world);
    expect(pick(world, 0, 'reroll')).toBe(false); // P0 is out of rerolls
    expect(computeStateHash(world)).toBe(hash);
    expect(pick(world, 1, 'reroll')).toBe(true); // P1 still has its own
    expect([p0.moduleRerollsRemaining, p1.moduleRerollsRemaining]).toEqual([0, 0]);

    // Full Dismantle: every eligible pilot +1 (team credit), capped at 3.
    grantFullDismantleReroll(world);
    expect([p0.moduleRerollsRemaining, p1.moduleRerollsRemaining]).toEqual([1, 1]);
    p0.moduleRerollsRemaining = 3;
    p1.status = 'SittingOut';
    grantFullDismantleReroll(world);
    expect([p0.moduleRerollsRemaining, p1.moduleRerollsRemaining]).toEqual([MAX_MODULE_REROLLS, 1]); // benched pilots forfeit
    p1.status = 'Alive';
    p1.lives = 0;
    p1.status = 'DownedBeacon';
    grantFullDismantleReroll(world);
    expect(p1.moduleRerollsRemaining).toBe(2); // DownedBeacon pilots still participate
    const pure = liveWorld({ arcadePure: true });
    grantFullDismantleReroll(pure);
    expect(pure.players[0].moduleRerollsRemaining).toBe(0);

    // Live path: a real Full Dismantle pays the reroll through settleBossOutcome.
    const live = liveWorld({ sectorId: S1, maxSectorIndex: 0 });
    const lp = live.players[0];
    expect(lp.moduleRerollsRemaining).toBe(1);
    spawnBoss(live, 'boss_s1_colossus', REG);
    live.boss.entryRemainingTicks = 0;
    for (const s of live.pools.enemies.slice(0, BOSS_RESERVED_SLOTS)) if (s.active && s.bossPartId !== null) s.hpSub = 0;
    stepPlayerDamageAndKills(live, REG, getLiveOverhaulContext(live, REG));
    settleBossOutcome(live, REG);
    expect([live.boss.defeated, live.boss.fullDismantled, live.economy.fullDismantles, lp.moduleRerollsRemaining]).toEqual([true, true, 1, 2]);
    lp.moduleRerollsRemaining = 3;
    spawnBoss(live, 'boss_s1_colossus', REG);
    live.boss.entryRemainingTicks = 0;
    for (const s of live.pools.enemies.slice(0, BOSS_RESERVED_SLOTS)) if (s.active && s.bossPartId !== null) s.hpSub = 0;
    stepPlayerDamageAndKills(live, REG, getLiveOverhaulContext(live, REG));
    settleBossOutcome(live, REG);
    expect(lp.moduleRerollsRemaining).toBe(MAX_MODULE_REROLLS);
  });

  it('survival ceilings hold under a full 8-module buildcraft on every plane (≤ 2 shields, ≤ 4 bombs, speed ≤ 864 even, exact 50 % focus, graze ≤ 24 px)', () => {
    for (const weaponId of ALL_WEAPONS) {
      const world = liveWorld({ weapons: [weaponId, null] });
      const p = world.players[0];
      const eligible = SYSTEM_MODULE_ORDER.filter((id) => isModuleEligibleForPlane(id, weaponId)).slice(0, MAX_MODULE_BAYS);
      installPilotModules(p, eligible, REG);
      const c = p.combatStats;
      expect(c.maxShieldCharges, weaponId).toBeLessThanOrEqual(2);
      expect(c.maxBombs, weaponId).toBeLessThanOrEqual(weaponId === 'wpn_flamer' ? 4 : 3);
      expect(c.maxBombs, weaponId).toBeGreaterThanOrEqual(WEAPON_PLANES[weaponId].maxBombs);
      expect(c.moveSpeedFx, weaponId).toBeLessThanOrEqual(864);
      expect(c.moveSpeedFx & 1, weaponId).toBe(0);
      expect(c.focusSpeedFx, weaponId).toBe(c.moveSpeedFx >> 1);
      expect(c.grazeRadiusFx, weaponId).toBeLessThanOrEqual(6_144);
      expect(c.grazeRadiusFx, weaponId).toBeGreaterThanOrEqual(WEAPON_PLANES[weaponId].grazeRadiusFx);
      expect(c.hitboxRadiusFx, weaponId).toBe(WEAPON_PLANES[weaponId].hitboxRadiusFx); // modules never move the hitbox
      expect(c.shatterLockoutTicks, weaponId).toBeGreaterThanOrEqual(120);
      expect(c.minRechargeTicks, weaponId).toBeGreaterThanOrEqual(1_680);
      expect(c.tractorRadiusFx, weaponId).toBeLessThanOrEqual(16_384);
      expect(c.pickupCollectRadiusFx, weaponId).toBe(PLAYER_PICKUP_R_FX + (eligible.includes('sys_util_ace_telemetry') ? 2_048 : 0));
      expect(p.shieldCharges, weaponId).toBeLessThanOrEqual(c.maxShieldCharges);
      expect(p.bombs, weaponId).toBeLessThanOrEqual(c.maxBombs);
      expect(BPS_ONE).toBe(10_000);
    }
  });
});
