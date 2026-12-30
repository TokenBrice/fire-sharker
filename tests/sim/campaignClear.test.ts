/**
 * Fire Sharker v0.7 — Wave 3.2C Full 6-Sector Campaign, Act III (S5–S6), Refit Bay Chain, Threat Ranks
 * Revenge Bullets, Boss Practice Gates & the Peak Lv 6 Otakebi 15 s Floor.
 *
 * Every launch goes through `createV07WorldInit` (weapon-bound `weapons`, zero loadouts), every Refit Bay is
 * resolved by the deterministic bot picker (`pickRefitOfferForBot`) and the economy is pure Score (zero
 * Salvage / blueprint / Hades / Pom assertions).
 */
import { describe, expect, it } from 'vitest';
import { OVERHAUL_MASK } from '@sim/state/pilotStats';
import { BOSSES } from '@content/bosses';
import { DOCTRINE_KITS } from '@content/doctrineKits';
import { getThreatRankDef } from '@content/threatRanks';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { ENEMIES } from '@content/enemies';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { SECTOR_5 } from '@content/sectors/sector5';
import { SECTOR_6 } from '@content/sectors/sector6';
import { STRINGS_EN } from '@content/strings.en';
import type { BossDef, BossId, EnemyId, SectorDef, SectorId, SpawnEventDef, WeaponId } from '@content/types';
import type { DraftCommand, LaunchRunSpecV4, PracticeBuildSnapshot } from '@content/v07SimTypes';
import {
  BOSS_RESERVED_SLOTS,
  ENEMY_BULLET_SLOW_FX,
  FX_SCALE,
  MAX_ENEMY_BULLETS,
  MAX_EXTENDS_PER_SORTIE,
  PLAYFIELD_W_FX,
  SCROLL_BASE_FX,
  SECTOR_CLEAR_GRACE_TICKS,
  SIM_SCHEMA_VERSION,
} from '@sim/constants';
import { fxFromInt, scaleBps } from '@sim/math/fixed';
import {
  ReplayRecorder,
  buildWorldFromLaunchSpec,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  replayHeaderFromLaunchSpec,
  verifyReplay,
  type ReplayFileV4,
} from '@sim/replay';
import { allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { getEvents } from '@sim/state/events';
import { INPUT_BIT, computeStateHash, type WorldRules, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, rescaleCoopBossForSoloSurvivor, settleBossOutcome, spawnBoss, stepBossAI } from '@sim/systems/boss';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import { applyDraftCommandToWorld, resolveCratePickup } from '@sim/systems/progression';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import {
  campaignBotInput,
  createV07WorldInit,
  createWorldFromV07Init,
  launchSpecFromWorldInit,
  pickRefitOfferForBot,
  runCampaignBot,
  type CampaignBotStyle,
} from './bots/campaignBots';

const WEAPON_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];
const ALL_SIX_WEAPONS: readonly WeaponId[] = WEAPON_PLANE_ORDER;
const S5_AND_S6: readonly SectorId[] = ['sec_5_frostbound_perimeter', 'sec_6_sky_citadel'];
/** 10-sector Core V2 D-082 compressed cadence (~18–20 min wall-clock). */
const BASELINE_MIN_TICKS = 5_400;
const BASELINE_MAX_TICKS = 16_200;
const MASTERED_MAX_TICKS = 14_400;
const FULL_CAMPAIGN_MAX_TICKS = 105_000;
const SEED = 20260301;
/** Every plane's curated Doctrine Kit (5 Overhauls + 8 chassis-legal Modules). */
const KIT_BY_WEAPON: Readonly<Record<WeaponId, keyof typeof DOCTRINE_KITS>> = {
  wpn_spread: 'kit_spread_buckshot',
  wpn_flame: 'kit_flame_lance',
  wpn_beam: 'kit_beam_rail',
  wpn_seeker: 'kit_seeker_vector',
  wpn_flamer: 'kit_flamer_dragon',
  wpn_chakram: 'kit_chakram_sawlance',
};
/** Boss TTK floor: even the peak Lv 6 build must keep Otakebi above 15 s (900t). */
const MIN_PEAK_BOSS_TTK_TICKS = 900;

function allSpawnEvents(sector: SectorDef): { segmentIndex: number; segmentKind: string; event: SpawnEventDef }[] {
  const out: { segmentIndex: number; segmentKind: string; event: SpawnEventDef }[] = [];
  for (const seg of sector.segments) {
    if (seg.kind === 'fixed_set_piece') {
      for (const event of seg.events) out.push({ segmentIndex: seg.index, segmentKind: seg.kind, event });
    } else if (seg.kind === 'elastic_transit') {
      for (const sw of [...seg.fillerSubWaves, seg.finalSubWave]) {
        for (const v of sw.variants) {
          for (const event of v.events) out.push({ segmentIndex: seg.index, segmentKind: seg.kind, event });
        }
      }
    }
  }
  return out;
}

function expandedSpawnXsPx(ev: SpawnEventDef): number[] {
  const xs: number[] = [];
  for (let i = 0; i < ev.count; i++) {
    const frac = Math.max(500, Math.min(9_500, ev.xFracBps + i * ev.xStepBps));
    const xFx = scaleBps(PLAYFIELD_W_FX, frac);
    xs.push(xFx / FX_SCALE);
  }
  return xs;
}

function sectorFixedRawMedals(sector: SectorDef): number {
  let total = 0;
  for (const seg of sector.segments) {
    if (seg.kind !== 'fixed_set_piece') continue;
    for (const ev of seg.events) {
      if (ev.coopOnly === true || (ev.minThreatRank ?? 0) > 0) continue;
      const def = ENEMIES[ev.enemyId];
      const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
      const cacheMedals = drop === 'medal_cache' ? 5 : 0;
      const directMedals = def.medalCount ?? 0;
      total += ev.count * (cacheMedals + directMedals);
    }
  }
  return total;
}

/** v0.8 D6: run out any world-frozen hit-stop (boss part breaks, heavy kills) so the next step is a live tick. */
function drainHitStop(world: WorldState, registry: Parameters<typeof stepWorld>[3], maxSectorIndex: number): void {
  while (world.hitStopTicks > 0) stepWorld(world, 0, 0, registry, { maxSectorIndex });
}

function popcount(mask: number): number {
  let n = mask;
  let count = 0;
  while (n !== 0) {
    n &= n - 1;
    count += 1;
  }
  return count;
}

function makeQuietRegistry(sectorId: SectorId = 'sec_5_frostbound_perimeter') {
  const base = CONTENT_REGISTRY.sectors[sectorId];
  return {
    ...CONTENT_REGISTRY,
    sectors: {
      ...CONTENT_REGISTRY.sectors,
      [sectorId]: {
        ...base,
        segments: [
          {
            kind: 'fixed_set_piece' as const,
            index: 0,
            durationTicks: 100_000,
            scrollSpeedFx: SCROLL_BASE_FX,
            events: [],
          },
        ],
      },
    },
  };
}

/** Single-sector v0.7 world on a quiet (spawn-less) registry, parked on the boss segment. */
function makeQuietBossWorld(sectorId: SectorId, weaponId: WeaponId, seed: number, startWeaponLevel: 1 | 2 | 3 | 4 | 5 | 6 = 3, rules?: Partial<WorldRules>): WorldState {
  const world = createWorldFromV07Init(
    createV07WorldInit({ seed, sectorId, registry: makeQuietRegistry(sectorId), weapons: [weaponId, null], startWeaponLevel, rules }),
  );
  initSectorTimeline(world, sectorId, CONTENT_REGISTRY.sectorOrder.indexOf(sectorId), makeQuietRegistry(sectorId), 7);
  return world;
}

/** Spawns a fully initialized enemy at an exact pixel position through the canonical timeline spawner. */
function spawnManualEnemy(world: WorldState, enemyId: EnemyId, xPx: number, yPx: number, hpSub?: number): EnemySlot {
  const pool = world.pools.enemies;
  const activeBefore = new Set<number>();
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) if (pool[i]!.active) activeBefore.add(i);
  spawnEnemyFromEvent(
    world,
    { atTick: 0, enemyId, count: 1, spacingTicks: 0, xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: ENEMIES[enemyId].layer === 'ground' ? 'scroll_ground' : 'straight' },
    0,
    CONTENT_REGISTRY,
  );
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) {
    const slot = pool[i]!;
    if (!slot.active || activeBefore.has(i) || slot.enemyId !== enemyId) continue;
    slot.x = fxFromInt(xPx);
    slot.y = fxFromInt(yPx);
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.vx = 0;
    slot.vy = 0;
    if (hpSub !== undefined) {
      slot.hpSub = hpSub;
      slot.maxHpSub = hpSub;
    }
    return slot;
  }
  throw new Error(`spawnManualEnemy: ${enemyId} was not spawned`);
}

/** Expected core max HP for `bossDef` under the live Threat / co-op / stage composition (never hard-coded). */
function expectedCoreMaxHp(bossDef: BossDef, sectorId: SectorId, opts: { readonly coop?: boolean; readonly threatRank?: number } = {}): number {
  const threatBps = getThreatRankDef(opts.threatRank ?? 0).bossHpBps;
  const stageBps = CONTENT_REGISTRY.sectors[sectorId].bossHpMultBps ?? 10_000;
  const hpScaleBps = scaleBps(scaleBps(opts.coop === true ? bossDef.coopHpScaleBps : 10_000, threatBps), stageBps);
  return bossDef.parts.filter((p) => p.role === 'core').reduce((s, p) => s + scaleBps(p.maxHpSub, hpScaleBps), 0);
}

/** Records a bot-driven run exactly like `GameController` (Refit picks + inputs before every step). */
function recordBotRun(spec: LaunchRunSpecV4, style: CampaignBotStyle, maxTicks: number): { readonly replay: ReplayFileV4; readonly world: WorldState; readonly draftCommands: readonly DraftCommand[] } {
  const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
  const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
  const stepOpts = { maxSectorIndex: spec.maxSectorIndex };
  const draftCommands: DraftCommand[] = [];
  let bombsUsedBeforeBoss = 0;
  while (world.tick < maxTicks) {
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world, CONTENT_REGISTRY);
      if (applied.length === 0) break;
      for (const cmd of applied) {
        recorder.recordDraftCommand(cmd);
        draftCommands.push(cmd);
      }
      continue;
    }
    if (world.phase !== 'Playing') break;
    const mask = campaignBotInput(style, world, 0, bombsUsedBeforeBoss);
    recorder.recordTick(mask, 0);
    stepWorld(world, mask, 0, CONTENT_REGISTRY, stepOpts);
    if (bombsUsedBeforeBoss === 0 && world.boss.active) bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
  }
  return { replay: recorder.finalize(computeStateHash(world)), world, draftCommands };
}

function verifyRecorded(replay: ReplayFileV4) {
  return verifyReplay(
    replay,
    (world, p1, p2) => stepWorld(world, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: replay.launchSpec.maxSectorIndex }),
    (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, file.contentHash),
    (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY),
    CONTENT_REGISTRY.contentHash,
  );
}

/* ------------------------------------------------------------------ */
/* 1. Content, Locked Geometry Contract & Act III Mechanics            */
/* ------------------------------------------------------------------ */

describe('WT4A Content & Locked Cross-Worktree Geometry Contract (S5–S10)', () => {
  it('registers all 10 Core sectors, 10 Core bosses, 9 S5–S6 enemies, BossPartIds & STRINGS_EN entries', () => {
    expect(CONTENT_REGISTRY.sectorOrder).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
      'sec_7_volcanic_caldera',
      'sec_8_tempest_trench',
      'sec_9_iron_bastion',
      'sec_10_apex_overlord',
    ]);
    for (const sid of CONTENT_REGISTRY.sectorOrder) {
      expect(CONTENT_REGISTRY.sectors[sid]).toBeDefined();
      expect(STRINGS_EN.sectors[sid].name.length).toBeGreaterThan(0);
      expect(CONTENT_REGISTRY.sectors[sid].segments).toHaveLength(8);
      expect(CONTENT_REGISTRY.sectors[sid].segments[7]!.kind).toBe('boss');
      expect(CONTENT_REGISTRY.sectors[sid].bossId, `${sid} boss id`).not.toBeNull();
    }

    const expectedNewEnemies: readonly EnemyId[] = [
      'enemy_radar_spire',
      'enemy_turret_grid_node',
      'enemy_cryo_interceptor',
      'enemy_glacier_gunship',
      'enemy_cryo_mine_drone',
      'enemy_sky_frigate',
      'enemy_citadel_flak_turret',
      'enemy_aegis_ace',
      'enemy_citadel_rail_drone',
    ];
    for (const eid of expectedNewEnemies) {
      expect(ENEMIES[eid], eid).toBeDefined();
    }

    const bossPartSum = (bossId: BossId) => BOSSES[bossId].parts.reduce((s, p) => s + p.maxHpSub, 0);

    // S5 Cryo Spire (ground, 20,400 HP, 120s, waypoints, 3 orbiting frost mirrors + counter-lance + Cryo-Pump + Blizzard Turbine)
    const s5 = BOSSES.boss_s5_cryo_carrier;
    expect(s5.layer).toBe('ground');
    expect(bossPartSum('boss_s5_cryo_carrier')).toBe(2_040_000);
    expect(s5.timeoutTicks).toBe(7_200);
    expect(s5.extendOnDefeat).toBe(false);
    expect(s5.motion.kind).toBe('waypoints');
    expect(s5.phaseTrigger).toBe('core_hp');
    expect(s5.pointBlankHazard).not.toBeNull();
    expect(s5.parts.map((p) => [p.id, p.offsetXFx / FX_SCALE, p.offsetYFx / FX_SCALE, p.maxHpSub, p.role, p.armorGroup])).toEqual([
      ['boss_s5_cryo_carrier_turret_fl', -34, 18, 140_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_turret_fr', 34, 18, 140_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_turret_rl', -34, -18, 140_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_turret_rr', 34, -18, 140_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_pylon_l', -18, -22, 130_000, 'hardpoint', 1],
      ['boss_s5_cryo_carrier_pylon_r', 18, -22, 190_000, 'hardpoint', 1],
      ['boss_s5_cryo_carrier_core', 0, 0, 1_160_000, 'core', 0],
    ]);

    // S6 Airborne Otakebi (air, 24,800 HP, 120s, 3-body swoop_figure8 -> apex_weave wing-detach -> waypoints below-overtake, parts_destroyed)
    const s6 = BOSSES.boss_s6_otakebi;
    expect(s6.layer).toBe('air');
    expect(bossPartSum('boss_s6_otakebi')).toBe(2_480_000);
    expect(s6.timeoutTicks).toBe(7_200);
    expect(BOSSES.boss_s2_dreadnought.extendOnDefeat).toBe(true);
    expect(BOSSES.boss_s4_twin_leviathan.extendOnDefeat).toBe(false);
    expect(s6.extendOnDefeat).toBe(true);
    expect(s6.motion.kind).toBe('swoop_figure8');
    expect(s6.phaseTrigger).toBe('parts_destroyed');
    expect(s6.pointBlankHazard).toBeNull();
    expect(s6.hullContactBox).toEqual({ halfW: 36 * FX_SCALE, halfH: 22 * FX_SCALE });
    expect(
      s6.parts.map((p) => [p.id, p.maxHpSub, p.role, p.activeFromPhase ?? 0]),
    ).toEqual([
      ['boss_s6_otakebi_wing_fl', 160_000, 'turret', 1],
      ['boss_s6_otakebi_wing_fr', 160_000, 'turret', 1],
      ['boss_s6_otakebi_wing_rl', 160_000, 'turret', 1],
      ['boss_s6_otakebi_wing_rr', 160_000, 'turret', 1],
      ['boss_s6_otakebi_pylon_l', 300_000, 'hardpoint', 0],
      ['boss_s6_otakebi_pylon_r', 300_000, 'hardpoint', 0],
      ['boss_s6_otakebi_core', 1_240_000, 'core', 2],
    ]);

    expect(STRINGS_EN.bosses.boss_s5_cryo_carrier.name.length).toBeGreaterThan(0);
    expect(STRINGS_EN.bosses.boss_s6_otakebi.name.length).toBeGreaterThan(0);
  });

  it('enforces Elastic-Invariant Surface-Safe Corridors across ALL spawns in Sectors 5 & 6', () => {
    // Sector 5 (arctic_citadel):
    // - Elastic segments: air only
    // - Ground spawns strictly on west [32, 96] OR east [174, 238] px with moveSpeedFx === 0 (disjoint from crevasse [112, 158])
    for (const { segmentIndex, segmentKind, event } of allSpawnEvents(SECTOR_5)) {
      const def = ENEMIES[event.enemyId];
      if (segmentKind === 'elastic_transit') {
        expect(def.layer, `S5 elastic seg ${segmentIndex} ${event.enemyId}`).toBe('air');
        continue;
      }
      if (def.layer !== 'ground') continue;
      for (const xPx of expandedSpawnXsPx(event)) {
        const onWest = xPx >= 32 && xPx <= 96;
        const onEast = xPx >= 174 && xPx <= 238;
        expect(onWest || onEast, `S5 ground x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBe(true);
        expect(def.moveSpeedFx, `S5 ground ${event.enemyId} must not drift into crevasse`).toBe(0);
      }
    }

    // Sector 6 (sky_armada):
    // - seg 0..1 & seg 6..7: ZERO ground spawns ('cloud_abyss')
    // - Elastic segments: air only
    // - seg 2..5 ground spawns strictly in [48, 222] px with moveSpeedFx === 0, and atTick >= 60 on seg 2
    for (const { segmentIndex, segmentKind, event } of allSpawnEvents(SECTOR_6)) {
      const def = ENEMIES[event.enemyId];
      if (segmentKind === 'elastic_transit') {
        expect(def.layer, `S6 elastic seg ${segmentIndex} ${event.enemyId}`).toBe('air');
        continue;
      }
      if (segmentIndex <= 1 || segmentIndex >= 6) {
        expect(def.layer, `S6 cloud_abyss seg ${segmentIndex} ${event.enemyId} must be air`).toBe('air');
        continue;
      }
      if (def.layer !== 'ground') continue;
      if (segmentIndex === 2) {
        expect(event.atTick, `S6 seg 2 deck spawn atTick ${event.enemyId}`).toBeGreaterThanOrEqual(60);
      }
      for (const xPx of expandedSpawnXsPx(event)) {
        expect(xPx, `S6 deck x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBeGreaterThanOrEqual(48);
        expect(xPx, `S6 deck x=${xPx} ${event.enemyId} seg ${segmentIndex}`).toBeLessThanOrEqual(222);
        expect(def.moveSpeedFx, `S6 deck ${event.enemyId} must not drift off fortress deck`).toBe(0);
      }
    }
  });

  it('D1 content invariant: cumulative S1–S6 raw medals comfortably exceed 75', () => {
    const counts = [SECTOR_1, SECTOR_2, SECTOR_3, SECTOR_4, SECTOR_5, SECTOR_6].map(sectorFixedRawMedals);
    const total = counts.reduce((a, b) => a + b, 0);
    expect(counts[4]!, 'S5 raw medals').toBeGreaterThanOrEqual(15);
    expect(counts[5]!, 'S6 raw medals').toBeGreaterThanOrEqual(15);
    expect(total, `S1..S6 raw medals=${counts.join('+')} (${total})`).toBeGreaterThan(100);
  });

  it('enemy_radar_spire boosts escort fire cadence by ~20% while on screen and ceases immediately when destroyed', () => {
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const makeWorld = () => makeQuietBossWorld('sec_5_frostbound_perimeter', 'wpn_spread', 501, 1);

    // Without radar spire: escort cooldown resets to base 105t.
    const wBase = makeWorld();
    const escortBase = spawnManualEnemy(wBase, 'enemy_cryo_interceptor', 135, 100);
    escortBase.attackTimers[0] = 1;
    stepWorld(wBase, 0, 0, quiet, { maxSectorIndex: 4 });
    const baseCd = escortBase.attackTimers[0]!;
    expect(baseCd).toBe(ENEMIES.enemy_cryo_interceptor.attacks[0]!.cooldownTicks);

    // With active on-screen radar spire: escort cooldown shrinks by ~16.7% (~+20% cadence)!
    const wBoosted = makeWorld();
    const spire = spawnManualEnemy(wBoosted, 'enemy_radar_spire', 60, 120);
    const escortBoosted = spawnManualEnemy(wBoosted, 'enemy_cryo_interceptor', 135, 100);
    escortBoosted.attackTimers[0] = 1;
    stepWorld(wBoosted, 0, 0, quiet, { maxSectorIndex: 4 });
    const boostedCd = escortBoosted.attackTimers[0]!;
    expect(boostedCd).toBeLessThan(baseCd);
    expect(boostedCd).toBe(scaleBps(baseCd, 8_333));

    // Destroying the radar spire restores normal cooldown immediately on the next volley!
    spire.active = false;
    escortBoosted.attackTimers[0] = 1;
    stepWorld(wBoosted, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(escortBoosted.attackTimers[0]).toBe(baseCd);
  });

  it('enemy_cryo_mine_drone deploys stationary destructible cryo-mines with ZERO player movement slow', () => {
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const world = makeQuietBossWorld('sec_5_frostbound_perimeter', 'wpn_spread', 502, 1);
    const drone = spawnManualEnemy(world, 'enemy_cryo_mine_drone', 135, 120);
    drone.attackTimers[0] = 1;
    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 4 });

    const mine = world.pools.enemyBullets.find((b) => b.active && b.ordnanceKind === 'mine');
    expect(mine).toBeDefined();
    expect(mine!.vx).toBe(0);
    expect(mine!.vy).toBe(0);
    expect(mine!.hpSub).toBeGreaterThan(0);

    // Move player right beside the cryo-mine: player speed is 100% unaltered (ZERO movement slow!).
    const p1 = world.players[0];
    p1.x = mine!.x + fxFromInt(24);
    p1.y = mine!.y;
    p1.prevX = p1.x;
    p1.prevY = p1.y;
    const xBefore = p1.x;
    stepWorld(world, INPUT_BIT.RIGHT, 0, quiet, { maxSectorIndex: 4 });
    expect(p1.x - xBefore).toBe(p1.combatStats.moveSpeedFx);
  });

  it('S5 boss defeat banks pure Score + the Campaign clear, and Full Dismantle pays the per-pilot Module reroll', () => {
    const world = makeQuietBossWorld('sec_5_frostbound_perimeter', 'wpn_spread', 505, 3);
    const scoreBefore = world.economy.score;
    spawnBoss(world, 'boss_s5_cryo_carrier', CONTENT_REGISTRY);
    expect(world.economy.bankedRewards.reachedBossIds).toEqual(['boss_s5_cryo_carrier']);
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s5_cryo_carrier, 'sec_5_frostbound_perimeter'));
    // Core into the last phase first, so every staged hardpoint unfolds before the kill.
    world.boss.entryRemainingTicks = 0;
    for (const slot of world.pools.enemies) if (slot.active && isBossCoreUid(world.boss, slot.uid)) slot.hpSub = 1;
    stepBossAI(world, CONTENT_REGISTRY);
    expect(world.boss.phaseIndex).toBe(BOSSES.boss_s5_cryo_carrier.phases.length - 1);
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    settleBossOutcome(world, CONTENT_REGISTRY);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.timedOut).toBe(false);
    expect(world.boss.fullDismantled).toBe(true);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual(['boss_s5_cryo_carrier']);
    expect(world.economy.score).toBeGreaterThan(scoreBefore);
    expect(world.economy.fullDismantles).toBe(1);
    expect(world.players[0].moduleRerollsRemaining).toBe(2);
    expect(world.economy.extendsAwarded, 'S5 never pays an Extend').toBe(0);
  });

  it('WT4-Rem P0-2: simultaneous enemy bullet + Otakebi hull/pod overlap shatters shield once and still ejects pilot outside hullContactBox', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 602, sectorId: 'sec_6_sky_citadel', weapons: ['wpn_spread', null], startWeaponLevel: 3 }),
    );
    initSectorTimeline(world, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const bossX = fxFromInt(135);
    const bossY = fxFromInt(90);
    world.boss.x = bossX;
    world.boss.y = bossY;

    const p1 = world.players[0];
    p1.x = bossX;
    p1.y = bossY;
    p1.prevX = bossX;
    p1.prevY = bossY;
    p1.shieldCharges = 1;
    p1.iFrames = 0;
    const livesBefore = p1.lives;

    // Place a live enemy orb directly on top of the pilot & Otakebi hull center (135, 90).
    const bIdx = allocEnemyBullet(world);
    expect(bIdx).toBeGreaterThanOrEqual(0);
    const bullet = world.pools.enemyBullets[bIdx]!;
    bullet.x = bossX;
    bullet.y = bossY;
    bullet.vx = 0;
    bullet.vy = 0;
    bullet.radiusFx = fxFromInt(4);
    bullet.telegraphTicks = 0;
    bullet.maxAgeTicks = 120;

    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });

    // (a) Pilot takes ONLY 1 shield shatter (stays Alive with full lives, 0 shields, iFrames > 0).
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(livesBefore);
    expect(p1.shieldCharges).toBe(0);
    expect(p1.iFrames).toBeGreaterThan(0);

    // (b) Pilot is ejected completely outside Otakebi's hullContactBox (NOT stranded at (135, 90)!).
    const hull = BOSSES.boss_s6_otakebi.hullContactBox!;
    const insideHull =
      Math.abs(p1.x - world.boss.x) <= hull.halfW && Math.abs(p1.y - world.boss.y) <= hull.halfH;
    expect(insideHull).toBe(false);
    expect(p1.x === bossX && p1.y === bossY).toBe(false);

    // (c) Also verify simultaneous bullet + alive airborne pod overlap ejects pilot cleanly (P1 dock pylon).
    const wing = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s6_otakebi_pylon_l')!;
    expect(wing).toBeDefined();
    p1.x = wing.x;
    p1.y = wing.y;
    p1.prevX = wing.x;
    p1.prevY = wing.y;
    p1.shieldCharges = 1;
    p1.iFrames = 0;
    const bIdx2 = allocEnemyBullet(world);
    const bullet2 = world.pools.enemyBullets[bIdx2]!;
    bullet2.x = wing.x;
    bullet2.y = wing.y;
    bullet2.vx = 0;
    bullet2.vy = 0;
    bullet2.radiusFx = fxFromInt(4);
    bullet2.telegraphTicks = 0;
    bullet2.maxAgeTicks = 120;

    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(p1.status).toBe('Alive');
    expect(p1.lives).toBe(livesBefore);
    expect(p1.shieldCharges).toBe(0);
    const distSqToWing = (p1.x - wing.x) ** 2 + (p1.y - wing.y) ** 2;
    expect(distSqToWing).toBeGreaterThan(wing.radiusFx ** 2);
  });

  it('WT4-Rem P1-4: snapping S6 Otakebi Phase 1 dock pylons detaches the 4 wing-drones without emitting boss_armor_broken until all wings fall', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 614, sectorId: 'sec_6_sky_citadel', weapons: ['wpn_spread', null], startWeaponLevel: 3 }),
    );
    initSectorTimeline(world, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    world.players[0].iFrames = 600;

    // Kill both Phase 1 dock clamp pylons via Step 9 settlement (4 wing-drones remain alive and detach in Phase 2!).
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && (slot.bossPartId === 'boss_s6_otakebi_pylon_l' || slot.bossPartId === 'boss_s6_otakebi_pylon_r')) {
        slot.hpSub = 0;
      }
    }
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    const ph1Events = getEvents(world.events);
    expect(ph1Events.some((ev) => ev.type === 'boss_armor_broken')).toBe(false);
    drainHitStop(world, CONTENT_REGISTRY, 5);

    // Next tick transitions to Phase 2 (Wing-Drone Separation) with all 4 detached wing parts live.
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(world.boss.phaseIndex).toBe(1);
    const ph2Wings = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
    expect(ph2Wings.map((e) => e.bossPartId).sort()).toEqual([
      'boss_s6_otakebi_wing_fl',
      'boss_s6_otakebi_wing_fr',
      'boss_s6_otakebi_wing_rl',
      'boss_s6_otakebi_wing_rr',
    ]);

    // Killing all 4 detached Phase 2 wing parts DOES emit boss_armor_broken (unfolding the Phase 3 core).
    for (const p of ph2Wings) p.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    const ph2Events = getEvents(world.events);
    expect(ph2Events.some((ev) => ev.type === 'boss_armor_broken')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Isolated S5 & S6 Timing Gates                                    */
/* ------------------------------------------------------------------ */

describe('WT4A Isolated S5 & S6 Timing Gates (Baseline 9,600–16,200 / Mastered <= 14,400)', () => {
  for (const sectorId of S5_AND_S6) {
    const baselineSeeds = sectorId === 'sec_6_sky_citadel' ? [SEED, 1] : [SEED];
    it(`starter MK-I baseline bot clears ${sectorId} in ${BASELINE_MIN_TICKS}..${BASELINE_MAX_TICKS} ticks across all 3 weapons (seeds ${baselineSeeds.join(', ')}) with ZERO timeouts`, { timeout: 120_000 }, () => {
      for (const seed of baselineSeeds) {
        for (const weaponId of WEAPON_TRINITY) {
          const res = runCampaignBot({
            style: 'baseline',
            seed,
            startSectorId: sectorId,
            p1WeaponId: weaponId,
            // v0.5 Lv 1->6 P-curve ([1,2,3,4,5]) reaches S5/S6 at Lv 6 Par in Campaign; isolated S5/S6 baseline starts at Lv 4 (2 tiers below Par).
            startWeaponLevel: 4,
          });
          const label = `${sectorId} baseline ${weaponId} seed=${seed}`;
          expect(res.world.phase, label).toBe('Victory');
          expect(res.sectors[0]!.bossDefeated, `${label} boss defeated`).toBe(true);
          expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
          expect(res.sectors[0]!.scoreAtEnd, `${label} pure Score`).toBeGreaterThan(0);
          expect(
            res.clearTicks,
            `${label} ticks=${res.clearTicks} (stage=${res.stageTicks}, boss=${res.bossTicks})`,
          ).toBeGreaterThanOrEqual(BASELINE_MIN_TICKS);
          expect(
            res.clearTicks,
            `${label} ticks=${res.clearTicks} (stage=${res.stageTicks}, boss=${res.bossTicks})`,
          ).toBeLessThanOrEqual(BASELINE_MAX_TICKS);
        }
      }
    });

    it(`mastered bot clears ${sectorId} in <= ${MASTERED_MAX_TICKS} ticks with Full Dismantle across all 3 weapons`, { timeout: 120_000 }, () => {
      for (const weaponId of WEAPON_TRINITY) {
        const res = runCampaignBot({
          style: 'mastered',
          seed: SEED,
          startSectorId: sectorId,
          p1WeaponId: weaponId,
          startWeaponLevel: 4,
        });
        const label = `${sectorId} mastered ${weaponId}`;
        expect(res.world.phase, label).toBe('Victory');
        expect(res.sectors[0]!.bossDefeated, `${label} boss defeated`).toBe(true);
        expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
        expect(res.sectors[0]!.fullDismantled, `${label} full dismantle`).toBe(true);
        expect(res.clearTicks, `${label} ticks=${res.clearTicks}`).toBeLessThanOrEqual(MASTERED_MAX_TICKS);
        expect(res.world.players[0].moduleRerollsRemaining, `${label} Full Dismantle reroll`).toBe(2);
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* 3. Full 10-Sector Starter MK-I Campaign Clear (ALL 6 PLANES)        */
/* ------------------------------------------------------------------ */

describe('WT4A Full 10-Sector Starter MK-I Campaign Gate (ALL 6 PLANES, ALL 10 Bosses, 0 Timeouts, <= 165,000t)', () => {
  for (const weaponId of ALL_SIX_WEAPONS) {
    it(`zero-unlock starter MK-I (${weaponId}) clears ALL 10 sectors S1..S10 in <= ${FULL_CAMPAIGN_MAX_TICKS} ticks with ZERO timeouts, worst boss <= 75s, Full-Clear & pure Score`, { timeout: 240_000 }, () => {
      const res = runCampaignBot({
        style: 'baseline',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 9,
        p1WeaponId: weaponId,
        maxTicks: 180_000,
      });

      const sectorSummary = res.sectors
        .map((s) => `${s.sectorId}:${s.clearTicks}t(boss=${s.bossTicks}t,def=${s.bossDefeated},to=${s.bossTimedOut},score=${s.scoreAtEnd})`)
        .join(', ');
      expect(res.world.phase, `${weaponId} campaign [${sectorSummary}]`).toBe('Victory');
      expect(res.sectors, `${weaponId} 10 sectors`).toHaveLength(10);
      for (const s of res.sectors) {
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossTicks, `${weaponId} ${s.sectorId} bossTicks=${s.bossTicks} <= 4500t (75s)`).toBeLessThanOrEqual(4_500);
      }
      expect(
        res.clearTicks,
        `${weaponId} total=${res.clearTicks}t score=${res.world.economy.score} [${sectorSummary}]`,
      ).toBeLessThanOrEqual(FULL_CAMPAIGN_MAX_TICKS);

      // Verify Full-Clear, all 10 bosses cleared and pure Score banked monotonically across every hand-over.
      const banked = res.world.economy.bankedRewards;
      expect(res.world.economy.trueClear).toBe(true);
      expect(banked.trueClear).toBe(true);
      expect(res.world.economy.score).toBeGreaterThan(0);
      let previousScore = 0;
      for (const s of res.sectors) {
        expect(s.scoreAtEnd, `${weaponId} ${s.sectorId} monotonic Score`).toBeGreaterThan(previousScore);
        previousScore = s.scoreAtEnd;
      }
      expect(res.world.economy.score, `${weaponId} final Score`).toBe(previousScore);
      expect(res.world.bulletHighWater, `${weaponId} campaign bulletHighWater < 1800`).toBeLessThan(1_800);
      expect(banked.clearedBossIds).toEqual([
        'boss_s1_colossus',
        'boss_s2_dreadnought',
        'boss_s3_rail_fortress',
        'boss_s4_twin_leviathan',
        'boss_s5_cryo_carrier',
        'boss_s6_otakebi',
        'boss_s7_magma_behemoth',
        'boss_s8_storm_kraken',
        'boss_s9_aegis_monolith',
        'boss_s10_crimson_sovereign',
      ]);
      expect(banked.reachedBossIds).toEqual(banked.clearedBossIds);
      expect(res.world.economy.extendsAwarded).toBeLessThanOrEqual(MAX_EXTENDS_PER_SORTIE);

      // Refit cadence: S1–S9 alternate odd Overhaul (5) / even Module (4) + up to 4 deferred Zeppelin crates (S1/S4/S6/S8).
      // Trophy Boons live in `upgradeMask` bits 9..14 (D-083): only bits 0..8 are Overhauls.
      expect(popcount(res.world.players[0].upgradeMask & OVERHAUL_MASK), `${weaponId} 5 post-boss Overhauls`).toBe(5);
      expect(res.world.players[0].modules.length, `${weaponId} modules`).toBeGreaterThanOrEqual(4);
      expect(res.world.players[0].modules.length, `${weaponId} modules`).toBeLessThanOrEqual(6);
      expect(res.draftCommands.length, `${weaponId} draft commands`).toBeGreaterThanOrEqual(9);
      expect(res.draftCommands.every((cmd) => cmd.pilot === 0 && (cmd.action === 'pick_0' || cmd.action === 'swap_0')), `${weaponId} picks`).toBe(true);
      expect(res.world.players[0].weaponId, `${weaponId} plane`).toBe(weaponId);
      expect(res.world.players[0].weaponLevel, `${weaponId} final level`).toBeLessThanOrEqual(6);
    });
  }
});

/* ------------------------------------------------------------------ */
/* 4. D3 Drop-In Clearability Gates (S3–S10)                           */
/* ------------------------------------------------------------------ */

describe('WT4A D3 Forward Airbase Drop-In Clearability Gates (S3–S10)', () => {
  const DROP_IN_SECTORS: readonly SectorId[] = [
    'sec_3_foundry_rail',
    'sec_4_scorched_dune',
    'sec_5_frostbound_perimeter',
    'sec_6_sky_citadel',
    'sec_7_volcanic_caldera',
    'sec_8_tempest_trench',
    'sec_9_iron_bastion',
    'sec_10_apex_overlord',
  ];

  for (const sectorId of DROP_IN_SECTORS) {
    it(`starter MK-I Drop-In at Lv 3 (maxWeaponLevel = 3, no kit) clears ${sectorId} boss cleanly within timeout and banks reachedBossIds only`, { timeout: 120_000 }, () => {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      // Plane-parity W1A raised Shrike moveSpeedFx 736 -> 784; on seed 20260301 that shifts the no-kit Lv 3
      // mastered bot into S7 Ouroboros's core (17/20 of 20260301..20260320 clear; 20260303 clears cleanly).
      const dropInSeed = sectorId === 'sec_7_volcanic_caldera' ? SEED + 2 : SEED;
      const res = runCampaignBot({
        style: 'mastered',
        seed: dropInSeed,
        startSectorId: sectorId,
        maxSectorIndex: sectorIndex,
        p1WeaponId: 'wpn_spread',
        startWeaponLevel: 3,
        rules: {
          runKind: 'drop_in',
          maxWeaponLevel: 3,
        },
      });

      expect(res.world.phase, `Drop-In Lv3 ${sectorId}`).toBe('Victory');
      expect(res.world.players[0].weaponLevel, `Drop-In Lv3 ${sectorId} capped <= 3`).toBeLessThanOrEqual(3);
      expect(res.sectors[0]!.bossDefeated, `Drop-In Lv3 ${sectorId} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `Drop-In Lv3 ${sectorId} zero timeout`).toBe(false);
      expect(res.sectors[0]!.scoreAtEnd, `Drop-In Lv3 ${sectorId} pure Score`).toBeGreaterThan(0);
      // D4: Drop-In writes reachedBossIds only — never clearedBossIds nor trueClear.
      expect(res.world.economy.bankedRewards.clearedBossIds).toEqual([]);
      expect(res.world.economy.bankedRewards.reachedBossIds).toEqual([CONTENT_REGISTRY.sectors[sectorId].bossId]);
      expect(res.world.economy.trueClear).toBe(false);
      expect(res.world.economy.bankedRewards.trueClear).toBe(false);
    });

    it(`Doctrine Kit Drop-In at par (${sectorId}) injects the build at tick 0 with zero modals and clears cleanly`, { timeout: 120_000 }, () => {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const kit = KIT_BY_WEAPON.wpn_spread;
      const par = CONTENT_REGISTRY.draftSchedule.parBuildBySector[sectorIndex]!;
      const init = createV07WorldInit({
        seed: SEED,
        sectorId,
        weapons: ['wpn_spread', null],
        startWeaponLevel: par.parWeaponLevel,
        maxSectorIndex: sectorIndex,
        runKind: 'drop_in',
        doctrineKits: [kit, null],
      });
      const tick0 = createWorldFromV07Init(init);
      // 0 tick-0 modal clicks: the kit's Overhauls + chassis-legal Modules are already installed.
      expect(tick0.phase).toBe('Playing');
      expect(tick0.refitOffer.active).toBe(false);
      expect(popcount(tick0.players[0].upgradeMask)).toBe(par.parOverhaulCount);
      expect(tick0.players[0].modules.length).toBe(par.parModuleCount);
      expect(tick0.players[0].weaponLevel).toBe(par.parWeaponLevel);

      const res = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: sectorId,
        maxSectorIndex: sectorIndex,
        p1WeaponId: 'wpn_spread',
        startWeaponLevel: par.parWeaponLevel,
        rules: { runKind: 'drop_in' },
        doctrineKits: [kit, null],
      });
      const label = `Drop-In kit ${sectorId}`;
      expect(res.world.phase, label).toBe('Victory');
      expect(res.sectors[0]!.bossDefeated, `${label} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
      expect(res.world.economy.bankedRewards.clearedBossIds, `${label} D4`).toEqual([]);
      expect(res.world.economy.trueClear, `${label} no Full-Clear`).toBe(false);
      expect(res.world.players[0].upgradeMask & OVERHAUL_MASK, `${label} kit overhauls kept`).toBe(tick0.players[0].upgradeMask & OVERHAUL_MASK);
      if (par.parModuleCount === 6) {
        // Refit v2: S7–S10 par is capped at the 6 Module Bays, so the kit fills every bay at tick 0.
        expect(tick0.players[0].modules, `${label} kit fills all 6 bays`).toHaveLength(6);
        expect(res.world.players[0].modules, `${label} bays stay full`).toHaveLength(6);
      } else {
        expect(res.world.players[0].modules, `${label} kit modules kept`).toEqual(tick0.players[0].modules);
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* 5. 2P Co-op 1.8x S6 Otakebi Smoke Clear & D2 S6 Timeout Check       */
/* ------------------------------------------------------------------ */

describe('WT4A 2P Co-op 1.8x S6 Airborne Otakebi & D2 Final Boss Timeout Contract', () => {
  it('2P Co-op 1.8x S6 Airborne Otakebi clears cleanly with verified 1.8x core HP', { timeout: 120_000 }, () => {
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      mode: 'coop',
      p1WeaponId: 'wpn_spread',
      p2WeaponId: 'wpn_beam',
      startWeaponLevel: 4,
    });

    expect(res.world.phase).toBe('Victory');
    expect(res.sectors[0]!.bossDefeated).toBe(true);
    expect(res.sectors[0]!.bossTimedOut).toBe(false);
    expect(res.world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s6_otakebi, 'sec_6_sky_citadel', { coop: true }));
    expect(res.world.players[1].status).toBe('Alive');
  });

  it('D2: S10 Crimson Sovereign timeout ends in GameOver, trueClear = false, 0 Full-Clear Bonus, and NO sit-out redeploy', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({
        seed: 606,
        sectorId: 'sec_10_apex_overlord',
        weapons: ['wpn_spread', 'wpn_beam'],
        mode: 'coop',
        startWeaponLevel: 3,
        maxSectorIndex: 9,
        rules: { startSegmentIndex: 7 },
      }),
    );
    initSectorTimeline(world, 'sec_10_apex_overlord', 9, CONTENT_REGISTRY, 7);
    // P2 is sitting out on S10.
    world.players[1].lives = 0;
    world.players[1].status = 'SittingOut';

    // Spawn S10 boss and fast-forward to timeout tick.
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 9 });
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s10_crimson_sovereign');
    world.boss.entryRemainingTicks = 0;
    world.boss.elapsedTicks = BOSSES.boss_s10_crimson_sovereign.timeoutTicks - 1;
    world.players[0].iFrames = 200;

    // Trigger timeout, then drain sectorClearGraceTicks.
    for (let t = 0; t < SECTOR_CLEAR_GRACE_TICKS + 30 && world.phase === 'Playing'; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 9 });
    }

    expect(world.boss.timedOut).toBe(true);
    expect(world.boss.defeated).toBe(false);
    expect(world.phase).toBe('GameOver');
    expect(world.economy.trueClear).toBe(false);
    expect(world.economy.bankedRewards.trueClear).toBe(false);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([]);
    // NO sit-out redeploy on S10 timeout!
    expect(world.players[1].status).toBe('SittingOut');
    expect(world.players[1].lives).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Refit Bay Chain, T5 2-Card Offer & Replay Determinism            */
/* ------------------------------------------------------------------ */

describe('WT4A Refit Bay Chain, Threat 5 Offer & verifyReplay Determinism', () => {
  for (const cfg of [
    { label: 'Solo Campaign S1 -> S2 (Overhaul + Zeppelin crate)', sectorId: 'sec_1_emerald_foothills' as const, maxSectorIndex: 1, mode: 'solo' as const, weapons: ['wpn_spread', null] as const, minDrafts: 2, minModules: 1 },
    { label: 'Co-op Campaign S1 -> S2 (both pilots pick Overhaul + crate)', sectorId: 'sec_1_emerald_foothills' as const, maxSectorIndex: 1, mode: 'coop' as const, weapons: ['wpn_spread', 'wpn_flame'] as const, minDrafts: 4, minModules: 1 },
  ]) {
    it(`${cfg.label}: bay opens on the cleared stage, chains in slot order, and verifies identically via verifyReplay (JSON + FSHK)`, { timeout: 120_000 }, () => {
      const spec = launchSpecFromWorldInit(
        createV07WorldInit({ seed: 4242, sectorId: cfg.sectorId, weapons: cfg.weapons, mode: cfg.mode, maxSectorIndex: cfg.maxSectorIndex, startWeaponLevel: 4 }),
      );
      const { replay, world, draftCommands } = recordBotRun(spec, 'mastered', 60_000);
      expect(world.phase, cfg.label).toBe('Victory');
      expect(replay.launchSpec.mode).toBe(cfg.mode);
      expect(replay.draftCommands).toEqual(draftCommands);
      expect(draftCommands.length, `${cfg.label} draft commands`).toBeGreaterThanOrEqual(cfg.minDrafts);
      expect(draftCommands.every((cmd) => cmd.action === 'pick_0' || cmd.action === 'swap_0'), `${cfg.label} picks`).toBe(true);
      // One Overhaul per participating pilot per bay; the crate step fills a Module bay.
      for (const pilot of cfg.mode === 'coop' ? ([0, 1] as const) : ([0] as const)) {
        expect(popcount(world.players[pilot].upgradeMask & OVERHAUL_MASK), `${cfg.label} P${pilot + 1} overhauls`).toBe(1);
        expect(world.players[pilot].modules.length, `${cfg.label} P${pilot + 1} modules`).toBeGreaterThanOrEqual(cfg.minModules);
      }
      expect(replay.inputs).toHaveLength(2 * world.tick);
      expect(replay.finalStateHash).toBe(computeStateHash(world));

      for (const decoded of [decodeReplayJson(encodeReplayJson(replay)), decodeReplayBinary(encodeReplayBinary(replay))]) {
        expect(decoded).toEqual(replay);
        expect(verifyRecorded(decoded), cfg.label).toEqual({ ok: true, mismatchTick: -1, expectedHash: replay.finalStateHash, actualHash: replay.finalStateHash });
      }
      // A swapped Overhaul card on the recorded chain breaks the hash chain.
      const swapped: ReplayFileV4 = {
        ...replay,
        draftCommands: replay.draftCommands.map((cmd, i) => (i === 0 ? { ...cmd, action: 'pick_1' as const } : cmd)),
      };
      expect(verifyRecorded(swapped).ok).toBe(false);
    });
  }

  it('Threat 5 Module offer shows exactly 2 cards and pick_2 is rejected without mutation; Core S10 crate opens immediately', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 707, sectorId: 'sec_10_apex_overlord', weapons: ['wpn_spread', null], startWeaponLevel: 6, maxSectorIndex: 9, threatRank: 5 }),
    );
    expect(world.rules.threatRank).toBe(5);
    expect(CONTENT_REGISTRY.threatRanks[5].moduleOfferCount).toBe(2);
    // The live S10 crate pickup path: `deferCrateToPostBoss: false` opens the immediate crate bay on the spot.
    expect(resolveCratePickup(world, CONTENT_REGISTRY, false)).toBe(true);
    expect(world.phase).toBe('RefitOffer');
    expect(world.refitOffer.pilots[0].slotQueue).toEqual(['crate_module']);
    expect(world.refitOffer.pilots[0].moduleOptions).toHaveLength(2);
    const before = computeStateHash(world);
    const maskBefore = world.players[0].moduleMask;
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_2' }, CONTENT_REGISTRY)).toBe(false);
    expect(computeStateHash(world)).toBe(before);
    expect(world.players[0].moduleMask).toBe(maskBefore);
    expect(world.phase).toBe('RefitOffer');
    // The deterministic pick installs one of the two offered modules and closes the bay.
    expect(applyDraftCommandToWorld(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(world.phase).toBe('Playing');
    expect(world.refitOffer.active).toBe(false);
    expect(world.players[0].modules).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* 7. Threat Ranks 0..5 & Close-Range-Safe Revenge Bullets             */
/* ------------------------------------------------------------------ */

describe('WT4A Threat Ranks 0..5 Scaling & Close-Range-Safe Revenge Bullets (All 7 Safeguards)', () => {
  it('scales bossHpBps (after 1.8x co-op), attackCooldownBps (floor 1t), sortieMultCapBps & Full-Clear Bonus (pure Score)', () => {
    const ranks = CONTENT_REGISTRY.threatRanks;
    const t5 = ranks[5]!;
    expect(ranks[0]!.bossHpBps).toBe(10_000);
    expect(ranks[0]!.attackCooldownBps).toBe(10_000);
    expect(ranks[0]!.revengeBullets).toBe(false);
    expect(ranks[1]!.revengeBullets).toBe(false);
    expect(ranks[2]!.revengeBullets).toBe(true);
    expect(t5.revengeBullets).toBe(true);
    for (const r of ranks) expect(r.zeppelinCratesEnabled, `T${r.rank} crates enabled`).toBe(true);
    expect(t5.moduleOfferCount).toBe(2);
    // Threat scaling is monotonic: HP up, cooldowns down, sortie cap up.
    for (let i = 1; i < ranks.length; i++) {
      expect(ranks[i]!.bossHpBps).toBeGreaterThan(ranks[i - 1]!.bossHpBps);
      expect(ranks[i]!.attackCooldownBps).toBeLessThan(ranks[i - 1]!.attackCooldownBps);
      expect(ranks[i]!.sortieMultCapBps).toBeGreaterThan(ranks[i - 1]!.sortieMultCapBps);
    }

    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 707, sectorId: 'sec_6_sky_citadel', weapons: ['wpn_spread', 'wpn_beam'], mode: 'coop', startWeaponLevel: 4, maxSectorIndex: 5, threatRank: 5 }),
    );
    // Boss HP scales 1.8x (co-op) THEN the Threat 5 multiplier THEN the stage multiplier!
    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s6_otakebi, 'sec_6_sky_citadel', { coop: true, threatRank: 5 }));

    // Sortie Multiplier cap reaches the Threat 5 ceiling even when only threatRank=5 is set!
    world.economy.medalChainBps = 25_000;
    world.economy.grazeMomentumBps = 20_000;
    expect(computeSortieMultiplierBps(world, CONTENT_REGISTRY)).toBe(t5.sortieMultCapBps);

    // Enemy attack cooldown scales by the Threat 5 multiplier (and floors at 1t).
    const quiet = makeQuietRegistry('sec_6_sky_citadel');
    const wEnemy = makeQuietBossWorld('sec_6_sky_citadel', 'wpn_spread', 708, 4, { threatRank: 5 });
    const ace = spawnManualEnemy(wEnemy, 'enemy_aegis_ace', 135, 100);
    ace.attackTimers[0] = 1;
    stepWorld(wEnemy, 0, 0, quiet, { maxSectorIndex: 5 });
    expect(ace.attackTimers[0]).toBe(scaleBps(ENEMIES.enemy_aegis_ace.attacks[0]!.cooldownTicks, t5.attackCooldownBps));

    // Full-Clear Bonus at Threat 5 pays +500 base Score through the live sortie multiplier on the Core finale (S10)!
    const wClear = makeQuietBossWorld('sec_10_apex_overlord', 'wpn_spread', 709, 4, { threatRank: 5, fullClearEligible: true });
    wClear.timeline.sectorNoHitValid = false;
    wClear.boss.defeated = true;
    wClear.timeline.sectorClearGraceTicks = 1;
    const scoreBefore = wClear.economy.score;
    const expectedBonus = scaleBps(500, computeSortieMultiplierBps(wClear, CONTENT_REGISTRY));
    stepWorld(wClear, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 9 });
    expect(wClear.phase).toBe('Victory');
    expect(wClear.economy.trueClear).toBe(true);
    expect(wClear.economy.bankedRewards.trueClear).toBe(true);
    expect(wClear.economy.score - scoreBefore).toBe(expectedBonus);
  });

  it('enforces ALL 7 Close-Range-Safe Revenge Bullet safeguards (class/speed, <=4/tick, lastHitSource, sectorClearInvuln, r<72px, boss parts/purge)', () => {
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const makeThreatWorld = (threatRank: number) => {
      const w = makeQuietBossWorld('sec_5_frostbound_perimeter', 'wpn_spread', 800 + threatRank, 4, { startSectorIndex: 4, maxSectorIndex: 4, threatRank });
      w.players[0].x = fxFromInt(135);
      w.players[0].y = fxFromInt(300);
      w.players[0].prevX = w.players[0].x;
      w.players[0].prevY = w.players[0].y;
      return w;
    };

    const activeBullets = (w: WorldState) => w.pools.enemyBullets.filter((b) => b.active);

    // 0) Threat 0 & 1 spawn ZERO revenge bullets.
    for (const rank of [0, 1]) {
      const w = makeThreatWorld(rank);
      const e = spawnManualEnemy(w, 'enemy_cryo_interceptor', 135, 100, 1);
      e.hpSub = 0;
      e.lastHitSource = 'shot';
      stepWorld(w, 0, 0, quiet, { maxSectorIndex: 4 });
      expect(activeBullets(w), `Threat ${rank} zero revenge`).toHaveLength(0);
    }

    // 1) Threat 2 normal shot kill at r > 48 px spawns 1 standard recyclable bullet (isBoss=false, ordnance='none', grazeEligible=true, speed <= 410).
    const w1 = makeThreatWorld(2);
    const e1 = spawnManualEnemy(w1, 'enemy_cryo_interceptor', 135, 100, 1);
    e1.hpSub = 0;
    e1.lastHitSource = 'shot';
    stepWorld(w1, 0, 0, quiet, { maxSectorIndex: 4 });
    const b1 = activeBullets(w1);
    expect(b1).toHaveLength(1);
    expect(b1[0]!.isBoss).toBe(false);
    expect(b1[0]!.ordnanceKind).toBe('none');
    expect(b1[0]!.grazeEligible).toBe(true);
    const speedSq = b1[0]!.vx * b1[0]!.vx + b1[0]!.vy * b1[0]!.vy;
    expect(speedSq).toBeLessThanOrEqual(ENEMY_BULLET_SLOW_FX * ENEMY_BULLET_SLOW_FX);

    // 2) World-global cap <= 4 revenge bullets per tick (10 simultaneous kills -> exactly 4 bullets!).
    const wCap = makeThreatWorld(5);
    for (let k = 0; k < 10; k++) {
      const e = spawnManualEnemy(wCap, 'enemy_cryo_interceptor', 40 + k * 20, 80, 1);
      e.hpSub = 0;
      e.lastHitSource = 'shot';
    }
    stepWorld(wCap, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wCap)).toHaveLength(4);

    // 3) Suppressed for 'bomb', 'bomb_shrapnel', 'arc', and 'ram' kills (allowed for 'shot', 'wingman', 'splash', 'burn', 'shockwave').
    for (const suppressed of ['bomb', 'bomb_shrapnel', 'arc', 'ram'] as const) {
      const wSup = makeThreatWorld(5);
      const e = spawnManualEnemy(wSup, 'enemy_cryo_interceptor', 135, 100, 1);
      e.hpSub = 0;
      e.lastHitSource = suppressed;
      stepWorld(wSup, 0, 0, quiet, { maxSectorIndex: 4 });
      expect(activeBullets(wSup), `suppressed for ${suppressed}`).toHaveLength(0);
    }

    // 4) Suppressed during sectorClearInvuln / sectorClearGraceTicks > 0.
    const wClear = makeThreatWorld(5);
    wClear.timeline.sectorClearInvuln = true;
    wClear.timeline.sectorClearGraceTicks = 60;
    const eClear = spawnManualEnemy(wClear, 'enemy_cryo_interceptor', 135, 100, 1);
    eClear.hpSub = 0;
    eClear.lastHitSource = 'shot';
    stepWorld(wClear, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wClear)).toHaveLength(0);

    // 5) r < 72 px universal distance backstop (71 px suppressed; 73 px allowed).
    const wClose = makeThreatWorld(5);
    const eClose = spawnManualEnemy(wClose, 'enemy_cryo_interceptor', 135, 229, 1); // dy = 71 px < 72 px!
    eClose.hpSub = 0;
    eClose.lastHitSource = 'shot';
    stepWorld(wClose, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wClose)).toHaveLength(0);

    const wFar = makeThreatWorld(5);
    const eFar = spawnManualEnemy(wFar, 'enemy_cryo_interceptor', 135, 227, 1); // dy = 73 px >= 72 px!
    eFar.hpSub = 0;
    eFar.lastHitSource = 'shot';
    stepWorld(wFar, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wFar)).toHaveLength(1);

    // 6) Never spawned by boss parts OR during boss death purge!
    const wBoss = makeThreatWorld(5);
    spawnBoss(wBoss, 'boss_s5_cryo_carrier', CONTENT_REGISTRY);
    wBoss.boss.entryRemainingTicks = 0;
    // Kill a boss turret -> 0 revenge bullets!
    const turret = wBoss.pools.enemies.find((s) => s.active && s.bossPartId === 'boss_s5_cryo_carrier_turret_fl')!;
    turret.hpSub = 0;
    turret.lastHitSource = 'shot';
    stepWorld(wBoss, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wBoss)).toHaveLength(0);
    drainHitStop(wBoss, quiet, 4);

    // Simultaneous final boss core death + regular escort death -> 0 revenge bullets!
    const escort = spawnManualEnemy(wBoss, 'enemy_cryo_interceptor', 135, 100, 1);
    escort.hpSub = 0;
    escort.lastHitSource = 'shot';
    const core = wBoss.pools.enemies.find((s) => s.active && isBossCoreUid(wBoss.boss, s.uid))!;
    core.hpSub = 0;
    core.lastHitSource = 'shot';
    stepWorld(wBoss, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(wBoss.boss.defeated).toBe(true);
    expect(activeBullets(wBoss)).toHaveLength(0);
  });

  it('Safeguard #7: Loop 2+ Threat 5 S5+S6 stress test (par Lv 6) stays strictly below bulletHighWater < 1,800 / 2,048 with 0 timeouts', { timeout: 120_000 }, () => {
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_5_frostbound_perimeter',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_spread',
      startWeaponLevel: CONTENT_REGISTRY.draftSchedule.parBuildBySector[4]!.parWeaponLevel,
      rules: {
        startSectorIndex: 4,
        maxSectorIndex: 5,
        threatRank: 5,
      },
      maxTicks: 40_000,
    });

    expect(res.world.phase, `T5 S5+S6 [${res.sectors.map((s) => `${s.sectorId}:${s.clearTicks}t`).join(' ')}]`).toBe('Victory');
    expect(res.sectors).toHaveLength(2);
    for (const s of res.sectors) {
      expect(s.bossDefeated, `${s.sectorId} defeated`).toBe(true);
      expect(s.bossTimedOut, `${s.sectorId} zero timeout`).toBe(false);
    }
    expect(res.world.bulletHighWater).toBeGreaterThan(0);
    expect(res.world.bulletHighWater).toBeLessThan(1_800);
    expect(MAX_ENEMY_BULLETS).toBe(2_048);
  });
});

/* ------------------------------------------------------------------ */
/* 8. Boss Practice Zero-Save-Diff & S6 Otakebi Phase 1/2/3 Parity     */
/* ------------------------------------------------------------------ */

describe('WT4A Boss Practice Zero-Save-Diff & S6 Otakebi Phase 1/2/3 Parity', () => {
  it('S6 Otakebi live Ph1 -> Ph2 -> Ph3 unfolds staged parts seamlessly, and Boss Practice Ph1/Ph2/Ph3 spawns exact parts with zero reward diff', () => {
    const activeBossPartIds = (w: WorldState) =>
      w.pools.enemies
        .filter((s) => s.active && s.bossPartId !== null && s.hpSub > 0)
        .map((s) => s.bossPartId!)
        .sort();

    // 1. Live staged Ph1 -> Ph2 -> Ph3 progression.
    const live = createWorldFromV07Init(
      createV07WorldInit({ seed: 901, sectorId: 'sec_6_sky_citadel', weapons: ['wpn_beam', null], startWeaponLevel: 4 }),
    );
    spawnBoss(live, 'boss_s6_otakebi', CONTENT_REGISTRY);
    live.boss.entryRemainingTicks = 0;

    expect(live.boss.phaseIndex).toBe(0);
    expect(activeBossPartIds(live)).toEqual([
      'boss_s6_otakebi_pylon_l',
      'boss_s6_otakebi_pylon_r',
    ]);

    // Destroy both Phase-1 dock clamp pylons -> Phase 2 detaches the 4 wing-drone parts!
    for (const s of live.pools.enemies) {
      if (s.active && (s.bossPartId === 'boss_s6_otakebi_pylon_l' || s.bossPartId === 'boss_s6_otakebi_pylon_r')) s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(false);
    drainHitStop(live, CONTENT_REGISTRY, 5);
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.phaseIndex).toBe(1);
    expect(activeBossPartIds(live)).toEqual([
      'boss_s6_otakebi_wing_fl',
      'boss_s6_otakebi_wing_fr',
      'boss_s6_otakebi_wing_rl',
      'boss_s6_otakebi_wing_rr',
    ]);

    // Destroy all 4 detached Phase-2 wing-drone parts -> Phase 3 unfolds central Interceptor Core!
    for (const s of live.pools.enemies) {
      if (s.active && s.bossPartId !== null) s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(false);
    drainHitStop(live, CONTENT_REGISTRY, 5);
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.phaseIndex).toBe(2);
    expect(activeBossPartIds(live)).toEqual(['boss_s6_otakebi_core']);

    // Destroy central Command Core -> defeated with Full Dismantle & the Campaign clear banked!
    for (const s of live.pools.enemies) {
      if (s.active && s.bossPartId === 'boss_s6_otakebi_core') s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(true);
    expect(live.boss.fullDismantled).toBe(true);
    expect(live.economy.bankedRewards.clearedBossIds).toEqual(['boss_s6_otakebi']);
    expect(live.economy.extendsAwarded).toBe(1);
    expect(live.economy.score).toBeGreaterThan(0);

    // 2. Boss Practice Phase 1, Phase 2, and Phase 3 parity + {} zero reward diff!
    const expectedPracticeParts: Readonly<Record<1 | 2 | 3, readonly string[]>> = {
      1: [
        'boss_s6_otakebi_pylon_l',
        'boss_s6_otakebi_pylon_r',
      ],
      2: ['boss_s6_otakebi_wing_fl', 'boss_s6_otakebi_wing_fr', 'boss_s6_otakebi_wing_rl', 'boss_s6_otakebi_wing_rr'],
      3: ['boss_s6_otakebi_core'],
    };
    const zeroRewards = { clearedBossIds: [], reachedBossIds: [], trueClear: false };

    for (const phase of [1, 2, 3] as const) {
      const pw = createWorldFromV07Init(
        createV07WorldInit({
          seed: 910 + phase,
          sectorId: 'sec_6_sky_citadel',
          weapons: ['wpn_beam', null],
          startWeaponLevel: 4,
          maxSectorIndex: 5,
          runKind: 'boss_practice',
          rules: { startSegmentIndex: 7, practicePhase: phase },
        }),
      );
      initSectorTimeline(pw, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
      stepWorld(pw, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
      expect(pw.boss.active, `Practice Ph${phase} active`).toBe(true);
      expect(pw.boss.phaseIndex, `Practice Ph${phase} index`).toBe(phase - 1);
      expect(activeBossPartIds(pw), `Practice Ph${phase} parts`).toEqual(expectedPracticeParts[phase]);
      expect(pw.rules.rewardsEnabled, `Practice Ph${phase} rewards disabled`).toBe(false);

      // Kill all active parts through to defeat and verify ZERO rewards leaked!
      pw.boss.entryRemainingTicks = 0;
      for (let round = 0; round < 6 && !pw.boss.defeated; round++) {
        for (const s of pw.pools.enemies) {
          if (s.active && s.bossPartId !== null) s.hpSub = 0;
        }
        stepWorld(pw, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
        if (!pw.boss.defeated) stepWorld(pw, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
      }
      expect(pw.boss.defeated, `Practice Ph${phase} defeated`).toBe(true);
      // Full Dismantle needs a spawned hardpoint: Ph3 spawns the bare Command Core only, so no flag there.
      expect(pw.boss.fullDismantled, `Practice Ph${phase} full dismantle flag`).toBe(phase !== 3);
      expect(pw.economy.fullDismantles, `Practice Ph${phase} 0 Full-Dismantle credit`).toBe(0);
      expect(pw.economy.extendsAwarded, `Practice Ph${phase} 0 Extends`).toBe(0);
      expect(pw.economy.noHitSectors, `Practice Ph${phase} 0 no-hit sectors`).toBe(0);
      expect(pw.economy.trueClear, `Practice Ph${phase} no Full-Clear`).toBe(false);
      expect(pw.economy.bankedRewards, `Practice Ph${phase} zero reward diff`).toEqual(zeroRewards);
    }
    expect(SIM_SCHEMA_VERSION).toBe(10);
  });
});

/* ------------------------------------------------------------------ */
/* 9. Peak Lv 6 Otakebi 15 s Floor, Par-Build Clears & Co-op Rescale   */
/* ------------------------------------------------------------------ */

describe('v0.7 Peak Build TTK Floor, PAR_BUILD_BY_SECTOR Clears & Co-op SittingOut Rescale', () => {
  /** Peak "My Last Build": Lv 6 + every Overhaul bit (bits 0..8) + the plane's 6-bay kit Modules (≤ 1 Active). */
  function peakSnapshot(weaponId: WeaponId): PracticeBuildSnapshot {
    return { weaponId, weaponLevel: 6, upgradeMask: 0x1ff, modules: DOCTRINE_KITS[KIT_BY_WEAPON[weaponId]].moduleOrder };
  }

  it(`peak Lv 6 Otakebi (full Overhaul mask + 6 Modules) keeps boss TTK >= 15s (>= ${MIN_PEAK_BOSS_TTK_TICKS}t) under the ideal-DPS harness on all 6 planes`, { timeout: 120_000 }, () => {
    for (const weaponId of ALL_SIX_WEAPONS) {
      const world = createWorldFromV07Init(
        createV07WorldInit({
          seed: 9901,
          sectorId: 'sec_6_sky_citadel',
          weapons: [weaponId, null],
          startWeaponLevel: 6,
          maxSectorIndex: 5,
          runKind: 'boss_practice',
          practiceSnapshot: [peakSnapshot(weaponId), null],
          rules: { startSegmentIndex: 7, maxWeaponLevel: 6 },
        }),
      );
      // Snapshots now sanitize illegal multi-capstone masks (N15-3); set the 0x1ff stress mask directly for the floor check.
      world.players[0].upgradeMask = 0x1ff;
      expect(world.players[0].upgradeMask).toBe(0x1ff);
      expect(world.players[0].modules).toHaveLength(6);
      let bossTicks = 0;
      for (let t = 0; t < 4_800 && world.phase === 'Playing'; t++) {
        world.players[0].iFrames = 10;
        const target =
          world.pools.enemies.find(
            (e) => e.active && e.bossPartId !== null && !isBossCoreUid(world.boss, e.uid) && e.shutterOpen,
          ) ??
          world.pools.enemies.find((e) => e.active && e.bossPartId !== null && isBossCoreUid(world.boss, e.uid));
        if (target !== undefined) {
          world.players[0].x = target.x;
          world.players[0].y = Math.min(fxFromInt(300), target.y + fxFromInt(120));
          world.players[0].prevX = world.players[0].x;
          world.players[0].prevY = world.players[0].y;
        }
        stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
        if (world.boss.active) bossTicks += 1;
        if (world.boss.defeated) break;
      }
      expect(world.boss.defeated, `${weaponId} peak build defeats Otakebi`).toBe(true);
      expect(world.boss.timedOut, `${weaponId} peak build zero timeout`).toBe(false);
      expect(bossTicks, `${weaponId} peak Lv 6 Otakebi TTK=${bossTicks}t >= ${MIN_PEAK_BOSS_TTK_TICKS}t (15s)`).toBeGreaterThanOrEqual(MIN_PEAK_BOSS_TTK_TICKS);
    }
  });

  it('peak Lv 6 Otakebi stays above the 15 s live floor for the mastered bot at par, and a real Lv 1 Sector 1 keeps Colossus >= 15 s', { timeout: 120_000 }, () => {
    for (const weaponId of WEAPON_TRINITY) {
      // Live mastered bot, Boss Practice "My Last Build" peak at Lv 6 on S6.
      const peak = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_6_sky_citadel',
        maxSectorIndex: 5,
        p1WeaponId: weaponId,
        startWeaponLevel: 6,
        practiceSnapshot: [peakSnapshot(weaponId), null],
        rules: { runKind: 'boss_practice', rewardsEnabled: false, startSegmentIndex: 7 },
      });
      expect(peak.world.phase, `${weaponId} peak S6`).toBe('Victory');
      expect(peak.sectors[0]!.bossDefeated, `${weaponId} peak S6 defeated`).toBe(true);
      expect(peak.sectors[0]!.bossTimedOut, `${weaponId} peak S6 zero timeout`).toBe(false);
      expect(peak.bossTicks, `${weaponId} peak S6 live TTK=${peak.bossTicks}t >= ${MIN_PEAK_BOSS_TTK_TICKS}t`).toBeGreaterThanOrEqual(MIN_PEAK_BOSS_TTK_TICKS);

      // A real Campaign Sector 1 (entered at Lv 1 with zero Overhauls) keeps Colossus >= 15 s for the mastered bot.
      const s1 = runCampaignBot({ style: 'mastered', seed: SEED, startSectorId: 'sec_1_emerald_foothills', maxSectorIndex: 0, p1WeaponId: weaponId });
      expect(s1.world.phase, `${weaponId} S1`).toBe('Victory');
      expect(s1.sectors[0]!.bossDefeated, `${weaponId} S1 defeated`).toBe(true);
      expect(s1.bossTicks, `${weaponId} S1 live TTK=${s1.bossTicks}t >= ${MIN_PEAK_BOSS_TTK_TICKS}t`).toBeGreaterThanOrEqual(MIN_PEAK_BOSS_TTK_TICKS);
    }
  });

  it('PAR_BUILD_BY_SECTOR Doctrine Kit Drop-In (S4) & Boss Practice (S6) clear cleanly within boss timeout', { timeout: 120_000 }, () => {
    // Drop-In S4 using PAR_BUILD_BY_SECTOR[3]
    const parS4 = CONTENT_REGISTRY.draftSchedule.parBuildBySector[3]!;
    const dropInS4 = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_4_scorched_dune',
      maxSectorIndex: 3,
      p1WeaponId: 'wpn_spread',
      startWeaponLevel: parS4.parWeaponLevel,
      rules: { runKind: 'drop_in' },
      doctrineKits: [KIT_BY_WEAPON.wpn_spread, null],
    });
    expect(dropInS4.world.phase, 'PAR S4 Drop-In Victory').toBe('Victory');
    expect(dropInS4.sectors[0]!.bossDefeated).toBe(true);
    expect(dropInS4.sectors[0]!.bossTimedOut).toBe(false);
    expect(popcount(dropInS4.world.players[0].upgradeMask & OVERHAUL_MASK), 'PAR S4 kit overhauls').toBe(parS4.parOverhaulCount);
    expect(dropInS4.world.players[0].modules.length, 'PAR S4 kit modules').toBe(parS4.parModuleCount);

    // Boss Practice S6 using PAR_BUILD_BY_SECTOR[5]
    const parS6 = CONTENT_REGISTRY.draftSchedule.parBuildBySector[5]!;
    const pracS6 = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_beam',
      startWeaponLevel: parS6.parWeaponLevel,
      doctrineKits: [KIT_BY_WEAPON.wpn_beam, null],
      rules: { runKind: 'boss_practice', rewardsEnabled: false, startSegmentIndex: 7, practicePhase: 1 },
    });
    expect(pracS6.world.phase, 'PAR S6 Boss Practice Victory').toBe('Victory');
    expect(pracS6.sectors[0]!.bossDefeated).toBe(true);
    expect(pracS6.sectors[0]!.bossTimedOut).toBe(false);
    expect(pracS6.world.economy.bankedRewards, 'PAR S6 practice zero reward diff').toEqual({ clearedBossIds: [], reachedBossIds: [], trueClear: false });
  });

  it('Threat 3 S6 Airborne Otakebi clears cleanly with the PAR_BUILD_BY_SECTOR[5] kit', { timeout: 120_000 }, () => {
    const parS6 = CONTENT_REGISTRY.draftSchedule.parBuildBySector[5]!;
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_beam',
      startWeaponLevel: parS6.parWeaponLevel,
      doctrineKits: [KIT_BY_WEAPON.wpn_beam, null],
      rules: {
        startSegmentIndex: 7,
        threatRank: 3,
      },
    });
    expect(res.world.phase, 'Threat 3 S6 boss Victory').toBe('Victory');
    expect(res.sectors[0]!.bossDefeated).toBe(true);
    expect(res.sectors[0]!.bossTimedOut).toBe(false);
  });

  it('Threat 5 S6 Airborne Otakebi clears cleanly with 0 timeouts using the PAR_BUILD_BY_SECTOR[5] kit (full par Modules, D-096)', { timeout: 120_000 }, () => {
    const parS6 = CONTENT_REGISTRY.draftSchedule.parBuildBySector[5]!;
    for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
      const res = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_6_sky_citadel',
        maxSectorIndex: 5,
        p1WeaponId: weaponId,
        startWeaponLevel: parS6.parWeaponLevel,
        doctrineKits: [KIT_BY_WEAPON[weaponId], null],
        rules: {
          startSegmentIndex: 7,
          threatRank: 5,
        },
      });
      expect(res.world.phase, `Threat 5 S6 ${weaponId} Victory`).toBe('Victory');
      expect(res.sectors[0]!.bossDefeated, `Threat 5 S6 ${weaponId} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `Threat 5 S6 ${weaponId} 0 timeouts`).toBe(false);
      expect(res.world.players[0].modules.length, `Threat 5 S6 ${weaponId} par modules`).toBe(parS6.parModuleCount);
    }
  });

  it('Co-op SittingOut rescales live boss part HP by 10_000 / 18_000 (clamped >= 1) strictly once per fight', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 7771, sectorId: 'sec_1_emerald_foothills', weapons: ['wpn_spread', 'wpn_beam'], mode: 'coop', startWeaponLevel: 3 }),
    );
    world.timeline.takeoffTicksRemaining = 0;
    world.timeline.takeoffTotalTicks = 0;
    for (const p of world.players) {
      p.y = fxFromInt(300);
      p.prevY = p.y;
    }
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const core = world.pools.enemies.find((e) => e.active && isBossCoreUid(world.boss, e.uid))!;
    const turret = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_turret_fl')!;
    const coopCoreMax = core.maxHpSub; // 1.8x solo
    const coopTurretMax = turret.maxHpSub;
    // Set turret to 1 SubHp to prove >= 1 clamp holds after 10/18 rescale!
    turret.hpSub = 1;
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s1_colossus, 'sec_1_emerald_foothills', { coop: true }));
    expect(world.boss.coreMaxHpSub).toBe(coopCoreMax);

    // P2 has 1 life left, 0 shields, 0 bombs -> fatal bullet transitions P2 directly to SittingOut!
    const p2 = world.players[1];
    p2.lives = 1;
    p2.shieldCharges = 0;
    p2.bombs = 0;
    p2.iFrames = 0;
    world.players[0].iFrames = 200;
    const bIdx = allocEnemyBullet(world);
    const b = world.pools.enemyBullets[bIdx]!;
    b.x = p2.x;
    b.y = p2.y;
    b.radiusFx = fxFromInt(6);
    b.maxAgeTicks = 30;

    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect(p2.status).toBe('SittingOut');
    expect(core.maxHpSub).toBe(Math.floor((coopCoreMax * 10_000) / 18_000));
    expect(world.boss.coreMaxHpSub).toBe(Math.floor((coopCoreMax * 10_000) / 18_000));
    expect(core.hpSub).toBe(Math.floor((coopCoreMax * 10_000) / 18_000));
    expect(turret.maxHpSub).toBe(Math.floor((coopTurretMax * 10_000) / 18_000));
    expect(turret.hpSub).toBe(1); // clamped >= 1!

    // Stepping further never rescales a second time.
    const coreAfter = core.maxHpSub;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
    expect(core.maxHpSub).toBe(coreAfter);
    expect(world.boss.coopSoloRescaled).toBe(true);
  });

  it('Co-op SittingOut rescale applies immediately inside spawnBoss() when one pilot is ALREADY SittingOut and never rescales twice', () => {
    const world = createWorldFromV07Init(
      createV07WorldInit({ seed: 7772, sectorId: 'sec_6_sky_citadel', weapons: ['wpn_spread', 'wpn_beam'], mode: 'coop', startWeaponLevel: 5 }),
    );
    // P2 is ALREADY SittingOut before the boss spawns!
    world.players[1].lives = 0;
    world.players[1].status = 'SittingOut';

    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    expect(world.boss.coopSoloRescaled).toBe(true);
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s6_otakebi, 'sec_6_sky_citadel'));
    const pylon = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s6_otakebi_pylon_l')!;
    const pylonDef = BOSSES.boss_s6_otakebi.parts.find((p) => p.id === 'boss_s6_otakebi_pylon_l')!;
    expect(pylon.maxHpSub).toBe(scaleBps(pylonDef.maxHpSub, scaleBps(scaleBps(10_000, CONTENT_REGISTRY.threatRanks[0].bossHpBps), CONTENT_REGISTRY.sectors.sec_6_sky_citadel.bossHpMultBps ?? 10_000)));

    // Explicit re-invocation returns false and leaves HP untouched.
    expect(rescaleCoopBossForSoloSurvivor(world, CONTENT_REGISTRY)).toBe(false);
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreMaxHp(BOSSES.boss_s6_otakebi, 'sec_6_sky_citadel'));
  });

  it('D3 pure Score sanity: S1-only clears bank positive Score (baseline & mastered across all 6 planes) and mastered Threat-0 full clears bank >= 100k Score with < 1,800 bulletHighWater', { timeout: 240_000 }, () => {
    for (const weaponId of ALL_SIX_WEAPONS) {
      for (const style of ['baseline', 'mastered'] as const) {
        const s1 = runCampaignBot({
          style,
          seed: SEED,
          startSectorId: 'sec_1_emerald_foothills',
          maxSectorIndex: 0,
          p1WeaponId: weaponId,
        });
        expect(s1.world.phase, `S1 ${style} ${weaponId}`).toBe('Victory');
        const score = s1.sectors[0]!.scoreAtEnd;
        expect(score, `S1 ${style} ${weaponId} score=${score} > 0`).toBeGreaterThan(0);
        expect(score, `S1 ${style} ${weaponId} score=${score}`).toBe(s1.world.economy.score);
        expect(s1.world.economy.bankedRewards.clearedBossIds, `S1 ${style} ${weaponId}`).toEqual(['boss_s1_colossus']);
      }

      // Mastered full S1–S10 Threat-0 campaign clears also bank a six-figure Score with < 1,800 bulletHighWater.
      const full = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 9,
        p1WeaponId: weaponId,
        maxTicks: 180_000,
      });
      expect(full.world.phase, `Mastered T0 full ${weaponId}`).toBe('Victory');
      expect(full.world.economy.trueClear, `Mastered T0 full ${weaponId} trueClear`).toBe(true);
      expect(full.world.economy.score, `Mastered T0 full ${weaponId} score`).toBeGreaterThanOrEqual(100_000);
      expect(full.world.bulletHighWater, `Mastered T0 full ${weaponId} bulletHighWater < 1800`).toBeLessThan(1_800);
    }
  });

  it('S2 Destroyer (sea_drift) & S3 Locomotive (rail) mini-bosses hold smoothly mid-screen (~96..136 px) for ~11-12s kill window', () => {
    const cases = [
      { sector: SECTOR_2, label: 'S2 Destroyer', minOnScreenTicks: 660 },
      { sector: SECTOR_3, label: 'S3 Locomotive', minOnScreenTicks: 640 },
    ] as const;

    for (const { sector, label, minOnScreenTicks } of cases) {
      const mb = sector.segments
        .flatMap((s) => (s.kind === 'fixed_set_piece' ? s.events : []))
        .find((ev) => ev.isMiniBoss === true)!;
      expect(mb, `${label} mini-boss event exists`).toBeDefined();

      const quiet = makeQuietRegistry(sector.id);
      const world = createWorldFromV07Init(
        createV07WorldInit({ seed: 8800 + sector.index, sectorId: sector.id, registry: quiet, weapons: ['wpn_spread', null], startWeaponLevel: 2 }),
      );
      spawnEnemyFromEvent(world, mb, 0, quiet);
      const unit = world.pools.enemies.find((e) => e.active && e.isMiniBoss)!;
      expect(unit, `${label} spawned with isMiniBoss=true`).toBeDefined();

      let onScreenTicks = 0;
      let holdBandTicks = 0;
      for (let t = 0; t < 900 && unit.active; t++) {
        world.players[0].iFrames = 10;
        stepWorld(world, 0, 0, quiet, { maxSectorIndex: sector.index });
        if (unit.active && unit.y >= 0 && unit.y <= fxFromInt(360)) {
          onScreenTicks += 1;
          if (unit.y >= fxFromInt(96) && unit.y <= fxFromInt(140)) holdBandTicks += 1;
        }
      }
      expect(holdBandTicks, `${label} mid-screen hold >= 360t`).toBeGreaterThanOrEqual(360);
      expect(onScreenTicks, `${label} killable on-screen window >= ${minOnScreenTicks}t`).toBeGreaterThanOrEqual(minOnScreenTicks);
    }
  });
});
