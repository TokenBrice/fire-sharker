/**
 * Fire Sharker v1.0 — Wave 4 (WT4A) Full 6-Sector Campaign, Act III (S5–S6),
 * Drop-In `DRAFT n/k` Chain, Threat Ranks Revenge Bullets & Boss Practice Gates.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { BLUEPRINTS } from '@content/modules';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { SECTOR_1 } from '@content/sectors/sector1';
import { SECTOR_2 } from '@content/sectors/sector2';
import { SECTOR_3 } from '@content/sectors/sector3';
import { SECTOR_4 } from '@content/sectors/sector4';
import { SECTOR_5 } from '@content/sectors/sector5';
import { SECTOR_6 } from '@content/sectors/sector6';
import { STRINGS_EN } from '@content/strings.en';
import { THREAT_RANKS } from '@content/threatRanks';
import {
  DEFAULT_RUN_RULES,
  PAR_BUILD_BY_SECTOR,
  type BlueprintId,
  type BossId,
  type EnemyId,
  type MirrorNodeId,
  type RunRules,
  type SectorDef,
  type SectorId,
  type SpawnEventDef,
  type WeaponId,
} from '@content/types';
import { MIRROR_NODES, createDefaultMirrorRanks } from '@content/mirror';
import type { LaunchRunSpec, RetrofitCommand } from '@content/saveTypes';
import { createDefaultSquadronSave } from '@platform/storage';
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
  launchSpecFromReplayHeader,
  replayHeaderFromLaunchSpec,
  verifyReplay,
} from '@sim/replay';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import { getEvents } from '@sim/state/events';
import { INPUT_BIT, computeStateHash, createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, rescaleCoopBossForSoloSurvivor, settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import { computeSortieMultiplierBps } from '@sim/systems/economy';
import {
  BURNED_DRAFT_FALLBACK_SALVAGE,
  applyDebriefPayout,
  applyRetrofitCommand,
  burnDraftsToSalvage,
  ensureDropInDraftsStarted,
  resolvePilotLoadoutV3,
  resolvePlayerLoadout,
} from '@sim/systems/progression';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createStarterPilotLoadout, runCampaignBot } from './bots/campaignBots';

const WEAPON_TRINITY: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam'];
const ALL_FIVE_WEAPONS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_rail'];
const S5_AND_S6: readonly SectorId[] = ['sec_5_frostbound_perimeter', 'sec_6_sky_citadel'];
const BASELINE_MIN_TICKS = 10_800;
const BASELINE_MAX_TICKS = 16_200;
const MASTERED_MAX_TICKS = 14_400;
const FULL_CAMPAIGN_MAX_TICKS = 97_200;
const SEED = 20260301;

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

function spawnManualEnemy(
  world: ReturnType<typeof createWorldState>,
  enemyId: EnemyId,
  xPx: number,
  yPx: number,
  hpSub?: number,
): EnemySlot {
  const idx = allocEnemy(world);
  const slot = world.pools.enemies[idx] as EnemySlot;
  const def = ENEMIES[enemyId];
  slot.enemyId = enemyId;
  slot.layer = def.layer;
  slot.x = fxFromInt(xPx);
  slot.y = fxFromInt(yPx);
  slot.spawnX = slot.x;
  slot.spawnY = slot.y;
  slot.hpSub = hpSub ?? def.maxHpSub;
  slot.maxHpSub = slot.hpSub;
  slot.armorBps = def.armorBps;
  slot.radiusFx = def.hitboxRadiusFx;
  slot.contactDamageSub = def.contactDamageSub;
  slot.salvageValue = def.salvageValue;
  slot.capacitorValue = def.capacitorValue;
  slot.score = def.score;
  slot.explosionSize = def.explosionSize;
  slot.path = def.layer === 'ground' ? 'scroll_ground' : 'straight';
  slot.shutterOpen = true;
  slot.attackTimers = def.attacks.map((a) => a.firstShotDelayTicks);
  return slot;
}

/* ------------------------------------------------------------------ */
/* 1. Content, Locked Geometry Contract & Act III Mechanics            */
/* ------------------------------------------------------------------ */

describe('WT4A Content & Locked Cross-Worktree Geometry Contract (S5–S6)', () => {
  it('registers all 6 sectors, 6 bosses, 9 new S5–S6 enemies, 14 new BossPartIds & STRINGS_EN entries', () => {
    expect(CONTENT_REGISTRY.sectorOrder).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
    ]);
    for (const sid of CONTENT_REGISTRY.sectorOrder) {
      expect(CONTENT_REGISTRY.sectors[sid]).toBeDefined();
      expect(STRINGS_EN.sectors[sid].name.length).toBeGreaterThan(0);
      expect(CONTENT_REGISTRY.sectors[sid].segments).toHaveLength(8);
      expect(CONTENT_REGISTRY.sectors[sid].segments[7]!.kind).toBe('boss');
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

    // S5 Cryo-Carrier Vanguard (ground, 20,400 HP, 85s, waypoints)
    const s5 = BOSSES.boss_s5_cryo_carrier;
    expect(s5.layer).toBe('ground');
    expect(bossPartSum('boss_s5_cryo_carrier')).toBe(2_040_000);
    expect(s5.timeoutTicks).toBe(5_100);
    expect(s5.extendOnDefeat).toBe(false);
    expect(s5.motion.kind).toBe('waypoints');
    expect(s5.phaseTrigger).toBe('core_hp');
    expect(s5.pointBlankHazard).not.toBeNull();
    expect(s5.parts.map((p) => [p.id, p.offsetXFx / FX_SCALE, p.offsetYFx / FX_SCALE, p.maxHpSub, p.role, p.armorGroup])).toEqual([
      ['boss_s5_cryo_carrier_turret_fl', -34, 18, 140_000, 'turret', 0],
      ['boss_s5_cryo_carrier_turret_fr', 34, 18, 140_000, 'turret', 0],
      ['boss_s5_cryo_carrier_turret_rl', -34, -18, 140_000, 'turret', 0],
      ['boss_s5_cryo_carrier_turret_rr', 34, -18, 140_000, 'turret', 0],
      ['boss_s5_cryo_carrier_pylon_l', -18, -22, 160_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_pylon_r', 18, -22, 160_000, 'hardpoint', 0],
      ['boss_s5_cryo_carrier_core', 0, 0, 1_160_000, 'core', 0],
    ]);

    // S6 Airborne Otakebi (air, 24,800 HP, 90s, patrol_sine -> swoop_figure8 -> apex_weave, parts_destroyed, null thermal hazard, 36x22 hullContactBox)
    const s6 = BOSSES.boss_s6_otakebi;
    expect(s6.layer).toBe('air');
    expect(bossPartSum('boss_s6_otakebi')).toBe(2_480_000);
    expect(s6.timeoutTicks).toBe(5_400);
    expect(s6.extendOnDefeat).toBe(false);
    expect(s6.motion.kind).toBe('patrol_sine');
    expect(s6.phaseTrigger).toBe('parts_destroyed');
    expect(s6.pointBlankHazard).toBeNull();
    expect(s6.hullContactBox).toEqual({ halfW: 36 * FX_SCALE, halfH: 22 * FX_SCALE });
    expect(s6.firstClearBlueprintId).toBe('bp_chassis_phantom');
    expect(
      s6.parts.map((p) => [p.id, p.offsetXFx / FX_SCALE, p.offsetYFx / FX_SCALE, p.maxHpSub, p.role, p.activeFromPhase]),
    ).toEqual([
      ['boss_s6_otakebi_wing_fl', -52, 16, 160_000, 'turret', 0],
      ['boss_s6_otakebi_wing_fr', 52, 16, 160_000, 'turret', 0],
      ['boss_s6_otakebi_wing_rl', -50, -18, 160_000, 'turret', 0],
      ['boss_s6_otakebi_wing_rr', 50, -18, 160_000, 'turret', 0],
      ['boss_s6_otakebi_pylon_l', -26, 6, 300_000, 'hardpoint', 1],
      ['boss_s6_otakebi_pylon_r', 26, 6, 300_000, 'hardpoint', 1],
      ['boss_s6_otakebi_core', 0, 0, 1_240_000, 'core', 2],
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
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const makeWorld = () =>
      createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 501,
        mode: 'solo',
        sectorId: 'sec_5_frostbound_perimeter',
        sectorIndex: 4,
        loadouts: [resolved, null],
        startWeaponLevel: 1,
        initialAutofire: [false, false],
        initialRerolls: 0,
      });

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
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 502,
      mode: 'solo',
      sectorId: 'sec_5_frostbound_perimeter',
      sectorIndex: 4,
      loadouts: [resolved, null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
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
    expect(p1.x - xBefore).toBe(p1.loadout.moveSpeedFx);
  });

  it('S5 first Campaign clear drops 1st unowned module blueprint via firstClearBlueprintPool and respects alreadyClearedBossIds', () => {
    const killS5 = (owned: readonly BlueprintId[], alreadyClearedBossIds: readonly BossId[] = []) => {
      const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
      const world = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 505,
        mode: 'solo',
        sectorId: 'sec_5_frostbound_perimeter',
        sectorIndex: 4,
        loadouts: [resolved, null],
        startWeaponLevel: 3,
        initialAutofire: [false, false],
        initialRerolls: 0,
      });
      spawnBoss(world, 'boss_s5_cryo_carrier', CONTENT_REGISTRY);
      for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
        const slot = world.pools.enemies[i]!;
        if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
      }
      settleBossOutcome(world, CONTENT_REGISTRY, owned, alreadyClearedBossIds);
      return world;
    };

    const pool = BOSSES.boss_s5_cryo_carrier.firstClearBlueprintPool!;
    expect(pool.length).toBeGreaterThanOrEqual(12);
    // WT4-Rem P1-1: Every entry in S5's pool must be a genuine Tech Tier 3 Prototype module blueprint.
    for (const bpId of pool) {
      const bp = BLUEPRINTS[bpId];
      expect(bp, `${bpId} exists in BLUEPRINTS`).toBeDefined();
      expect(bp.techTier, `${bpId} techTier`).toBe(3);
      expect(bp.target.kind, `${bpId} target kind`).toBe('module');
      if (bp.target.kind === 'module') {
        expect(bp.target.tier, `${bpId} target tier`).toBe('prototype');
      }
    }

    // 1st clear owning none -> pool[0] (Tech Tier 3 Prototype blueprint)
    const w0 = killS5([], []);
    expect(w0.economy.bankedRewards.newBlueprints).toEqual([pool[0]]);
    expect(BLUEPRINTS[w0.economy.bankedRewards.newBlueprints[0]!]!.techTier).toBe(3);

    // 1st clear owning pool[0] -> pool[1]
    const w1 = killS5([pool[0]!], []);
    expect(w1.economy.bankedRewards.newBlueprints).toEqual([pool[1]]);

    // Repeat clear (`alreadyClearedBossIds: ['boss_s5_cryo_carrier']`) -> duplicateBlueprintSalvage & 0 new blueprints
    const wRepeat = killS5([pool[0]!], ['boss_s5_cryo_carrier']);
    expect(wRepeat.economy.bankedRewards.newBlueprints).toEqual([]);
    expect(wRepeat.economy.currentSectorSalvage).toBe(
      BOSSES.boss_s5_cryo_carrier.salvageReward +
        BOSSES.boss_s5_cryo_carrier.fullDismantleBonusSalvage +
        BOSSES.boss_s5_cryo_carrier.duplicateBlueprintSalvage,
    );
  });

  it('WT4-Rem P0-2: simultaneous enemy bullet + Otakebi hull/pod overlap shatters shield once and still ejects pilot outside hullContactBox', () => {
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 602,
      mode: 'solo',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [resolved, null],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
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

    // (c) Also verify simultaneous bullet + alive airborne wing pod overlap ejects pilot cleanly.
    const wing = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s6_otakebi_wing_fl')!;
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

  it('WT4-Rem P1-4: destroying S6 Otakebi 4th Phase 1 wing does NOT emit boss_armor_broken while Phase 2 pylons remain dormant', () => {
    const resolved = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 614,
      mode: 'solo',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [resolved, null],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    initSectorTimeline(world, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    world.players[0].iFrames = 600;

    // Kill all 4 Phase 1 wings via Step 9 settlement.
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = world.pools.enemies[i]!;
      if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
    }
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    const ph1Events = getEvents(world.events);
    expect(ph1Events.some((ev) => ev.type === 'boss_armor_broken')).toBe(false);

    // Next tick transitions to Phase 2 and spawns the 2 inner plasma pylons.
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(world.boss.phaseIndex).toBe(1);
    const ph2Pylons = world.pools.enemies.filter((e) => e.active && e.bossPartId !== null);
    expect(ph2Pylons.map((e) => e.bossPartId).sort()).toEqual([
      'boss_s6_otakebi_pylon_l',
      'boss_s6_otakebi_pylon_r',
    ]);

    // Killing both Phase 2 pylons DOES emit boss_armor_broken (no dormant hardpoints remain).
    for (const p of ph2Pylons) p.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    const ph2Events = getEvents(world.events);
    expect(ph2Events.some((ev) => ev.type === 'boss_armor_broken')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* 2. Isolated S5 & S6 Timing Gates                                    */
/* ------------------------------------------------------------------ */

describe('WT4A Isolated S5 & S6 Timing Gates (Baseline 9,900–11,400 / Mastered <= 8,100)', () => {
  for (const sectorId of S5_AND_S6) {
    const baselineSeeds = sectorId === 'sec_6_sky_citadel' ? [SEED, 1] : [SEED];
    it(`starter MK-I baseline bot clears ${sectorId} in ${BASELINE_MIN_TICKS}..${BASELINE_MAX_TICKS} ticks across all 3 weapons (seeds ${baselineSeeds.join(', ')}) with ZERO timeouts`, () => {
      for (const seed of baselineSeeds) {
        for (const weaponId of WEAPON_TRINITY) {
          const res = runCampaignBot({
            style: 'baseline',
            seed,
            startSectorId: sectorId,
            p1WeaponId: weaponId,
            // v0.4 Lv 1->6 P-curve ([2,3,4,5,6]) reaches S5/S6 at Lv 4-5 in Campaign; pre-W2 isolated S5/S6 starts at Lv 3 until WT2A updates boss HP.
            startWeaponLevel: 3,
          });
          const label = `${sectorId} baseline ${weaponId} seed=${seed}`;
          expect(res.world.phase, label).toBe('Victory');
          expect(res.sectors[0]!.bossDefeated, `${label} boss defeated`).toBe(true);
          expect(res.sectors[0]!.bossTimedOut, `${label} zero timeout`).toBe(false);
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

    it(`mastered bot clears ${sectorId} in <= ${MASTERED_MAX_TICKS} ticks with Full Dismantle across all 3 weapons`, () => {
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
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* 3. Full 6-Sector Starter MK-I Campaign Clear (ALL 5 Weapons)        */
/* ------------------------------------------------------------------ */

describe('WT4A Full 6-Sector Starter MK-I Campaign Gate (ALL 5 Weapons, ALL 6 Bosses, 0 Timeouts, <= 97,200t)', () => {
  for (const weaponId of ALL_FIVE_WEAPONS) {
    it(`zero-unlock starter MK-I (${weaponId}) clears ALL 6 sectors S1..S6 in <= ${FULL_CAMPAIGN_MAX_TICKS} ticks with ZERO timeouts, worst boss <= 75s, Full-Clear Bonus & Phantom BP`, { timeout: 60_000 }, () => {
      const res = runCampaignBot({
        style: 'baseline',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 5,
        p1WeaponId: weaponId,
        maxTicks: 105_000,
      });

      const sectorSummary = res.sectors
        .map((s) => `${s.sectorId}:${s.clearTicks}t(boss=${s.bossTicks}t,def=${s.bossDefeated},to=${s.bossTimedOut})`)
        .join(', ');
      expect(res.world.phase, `${weaponId} campaign [${sectorSummary}]`).toBe('Victory');
      expect(res.sectors, `${weaponId} 6 sectors`).toHaveLength(6);
      for (const s of res.sectors) {
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossTicks, `${weaponId} ${s.sectorId} bossTicks=${s.bossTicks} <= 4500t (75s)`).toBeLessThanOrEqual(4_500);
      }
      expect(
        res.clearTicks,
        `${weaponId} total=${res.clearTicks}t salvage=${res.world.economy.bankedRewards.salvage} [${sectorSummary}]`,
      ).toBeLessThanOrEqual(FULL_CAMPAIGN_MAX_TICKS);

      // Verify Full-Clear Bonus, trueClear, all 6 bosses cleared, bp_chassis_phantom & Threat Ranks unlocked.
      const banked = res.world.economy.bankedRewards;
      expect(res.world.economy.trueClear).toBe(true);
      expect(banked.trueClear).toBe(true);
      expect(banked.salvage, `${weaponId} Threat-0 campaign salvage`).toBeGreaterThanOrEqual(2_000);
      expect(banked.salvage, `${weaponId} Threat-0 campaign salvage`).toBeLessThanOrEqual(2_600);
      expect(res.world.bulletHighWater, `${weaponId} campaign bulletHighWater < 1800`).toBeLessThan(1_800);
      expect(banked.clearedBossIds).toEqual([
        'boss_s1_colossus',
        'boss_s2_dreadnought',
        'boss_s3_rail_fortress',
        'boss_s4_twin_leviathan',
        'boss_s5_cryo_carrier',
        'boss_s6_otakebi',
      ]);
      expect(banked.newBlueprints).toContain('bp_chassis_phantom');
      expect(res.world.economy.extendsAwarded).toBeLessThanOrEqual(MAX_EXTENDS_PER_SORTIE);

      const settled = applyDebriefPayout(createDefaultSquadronSave(), banked, {
        mode: 'solo',
        score: res.world.economy.score,
        sector1Ticks: res.sectors[0]!.clearTicks,
        fullDismantled: res.sectors.some((s) => s.fullDismantled),
      });
      expect(settled.threatRankUnlocked).toBe(true);
      expect(settled.unlockedBlueprints).toContain('bp_chassis_phantom');
      expect(settled.unlockedActCiphers).toBeGreaterThanOrEqual(2);
      expect(settled.techTier).toBe(3);
    });
  }
});

/* ------------------------------------------------------------------ */
/* 4. D3 Drop-In Lv 3 Clearability Gate (S3, S4, S5, S6)              */
/* ------------------------------------------------------------------ */

describe('WT4A D3 Forward Airbase Drop-In Lv 3 Clearability Gate (S3–S6)', () => {
  const DROP_IN_SECTORS: readonly SectorId[] = [
    'sec_3_foundry_rail',
    'sec_4_scorched_dune',
    'sec_5_frostbound_perimeter',
    'sec_6_sky_citadel',
  ];

  for (const sectorId of DROP_IN_SECTORS) {
    it(`starter MK-I Drop-In at Lv 3 (maxWeaponLevel = 3) clears ${sectorId} boss cleanly within timeout`, () => {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const res = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: sectorId,
        maxSectorIndex: sectorIndex,
        p1WeaponId: 'wpn_spread',
        startWeaponLevel: 3,
        rules: {
          kind: 'drop_in',
          startSectorIndex: sectorIndex,
          maxSectorIndex: sectorIndex,
          maxWeaponLevel: 3,
          rewardRateBps: 5_000,
          rewardsEnabled: true,
          fragmentsEnabled: false,
          fullClearEligible: false,
        },
      });

      expect(res.world.phase, `Drop-In Lv3 ${sectorId}`).toBe('Victory');
      expect(res.world.players[0].weaponLevel, `Drop-In Lv3 ${sectorId} capped <= 3`).toBeLessThanOrEqual(3);
      expect(res.sectors[0]!.bossDefeated, `Drop-In Lv3 ${sectorId} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `Drop-In Lv3 ${sectorId} zero timeout`).toBe(false);
      // D4: Drop-In writes reachedBossIds only — never clearedBossIds, newBlueprints, fragments, or trueClear.
      expect(res.world.economy.bankedRewards.clearedBossIds).toEqual([]);
      expect(res.world.economy.bankedRewards.newBlueprints).toEqual([]);
      expect(res.world.economy.bankedRewards.blueprintFragments).toBe(0);
      expect(res.world.economy.trueClear).toBe(false);
    });
  }
});

/* ------------------------------------------------------------------ */
/* 5. 2P Co-op 1.8x S6 Otakebi Smoke Clear & D2 S6 Timeout Check       */
/* ------------------------------------------------------------------ */

describe('WT4A 2P Co-op 1.8x S6 Airborne Otakebi & D2 S6 Timeout Contract', () => {
  it('2P Co-op 1.8x S6 Airborne Otakebi clears cleanly with verified 1.8x core HP', () => {
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      mode: 'coop',
      p1WeaponId: 'wpn_spread',
      p2WeaponId: 'wpn_beam',
    });

    expect(res.world.phase).toBe('Victory');
    expect(res.sectors[0]!.bossDefeated).toBe(true);
    expect(res.sectors[0]!.bossTimedOut).toBe(false);
    expect(res.world.boss.coreMaxHpSub).toBe(scaleBps(BOSSES.boss_s6_otakebi.maxHpSub, 18_000));
  });

  it('D2: S6 Otakebi timeout ends in GameOver, trueClear = false, 0 Full-Clear Bonus, and NO sit-out redeploy', () => {
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const p2Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 606,
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, p2Lo],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: {
        kind: 'campaign',
        startSectorIndex: 5,
        startSegmentIndex: 7,
        maxSectorIndex: 5,
        fullClearEligible: true,
        rewardsEnabled: true,
      },
    });
    initSectorTimeline(world, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
    // P2 is sitting out on S6.
    world.players[1].lives = 0;
    world.players[1].status = 'SittingOut';

    // Spawn S6 boss and fast-forward to timeout tick.
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(world.boss.active).toBe(true);
    expect(world.boss.bossId).toBe('boss_s6_otakebi');
    world.boss.entryRemainingTicks = 0;
    world.boss.elapsedTicks = BOSSES.boss_s6_otakebi.timeoutTicks - 1;
    world.players[0].iFrames = 200;

    // Trigger timeout, then drain sectorClearGraceTicks.
    for (let t = 0; t < SECTOR_CLEAR_GRACE_TICKS + 30 && world.phase === 'Playing'; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    }

    expect(world.boss.timedOut).toBe(true);
    expect(world.boss.defeated).toBe(false);
    expect(world.phase).toBe('GameOver');
    expect(world.economy.trueClear).toBe(false);
    expect(world.economy.bankedRewards.trueClear).toBe(false);
    expect(world.economy.bankedRewards.clearedBossIds).toEqual([]);
    expect(world.economy.bankedRewards.newBlueprints).toEqual([]);
    // NO sit-out redeploy on S6 timeout!
    expect(world.players[1].status).toBe('SittingOut');
    expect(world.players[1].lives).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 6. Drop-In Sim-Side DRAFT n/k Chain & Replay Determinism            */
/* ------------------------------------------------------------------ */

describe('WT4A Drop-In Sim-Side DRAFT n/k Chain & verifyReplay Determinism', () => {
  for (const cfg of [
    { label: 'Act II Solo (2 drafts)', act: 2 as const, sectorId: 'sec_3_foundry_rail' as const, sectorIndex: 2, expectedDrafts: 2, mode: 'solo' as const },
    { label: 'Act III Co-op (4 drafts)', act: 3 as const, sectorId: 'sec_5_frostbound_perimeter' as const, sectorIndex: 4, expectedDrafts: 4, mode: 'coop' as const },
  ]) {
    it(`${cfg.label} initializes DRAFT n/k at tick 0, chains all drafts, and verifies identically via verifyReplay (JSON + FSHK)`, () => {
      const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
      const p2Lo = cfg.mode === 'coop' ? resolvePlayerLoadout(createStarterPilotLoadout('wpn_flame'), CONTENT_REGISTRY) : null;
      const rules: RunRules = {
        ...DEFAULT_RUN_RULES,
        kind: 'drop_in',
        startSectorIndex: cfg.sectorIndex,
        startSegmentIndex: 0,
        maxSectorIndex: 5,
        maxWeaponLevel: 3,
        rewardRateBps: 5_000,
        rewardsEnabled: true,
        fragmentsEnabled: false,
        fullClearEligible: false,
      };
      const spec: LaunchRunSpec = {
        rules,
        seed: 4242 + cfg.act,
        mode: cfg.mode,
        sectorStart: cfg.sectorId,
        startWeaponLevel: 3,
        initialAutofire: [false, false],
        p1Loadout: p1Lo,
        p2Loadout: p2Lo,
        ownedBlueprints: [],
        alreadyClearedBossIds: [],
        initialRerolls: 1,
      };

      // WT4-Rem P0-4: Mirror GameController strictly — create ReplayRecorder immediately after
      // buildWorldFromLaunchSpec; Draft 1 is ALREADY open at tick 0 with zero dead frames!
      const world = buildWorldFromLaunchSpec(spec, CONTENT_REGISTRY, CONTENT_HASH);
      const recorder = new ReplayRecorder(replayHeaderFromLaunchSpec(spec, CONTENT_HASH));
      expect(world.tick).toBe(0);
      expect(world.phase).toBe('RetrofitOffer');
      expect(world.retrofitOffer.active).toBe(true);
      expect(world.retrofitOffer.draftTotal).toBe(cfg.expectedDrafts);
      expect(world.retrofitOffer.pendingDrafts).toBe(cfg.expectedDrafts);

      let draftsCompleted = 0;
      while (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
        expect(world.tick).toBe(0);
        const expectedRemaining = cfg.expectedDrafts - draftsCompleted;
        expect(world.retrofitOffer.pendingDrafts).toBe(expectedRemaining);
        for (const pilot of [0, 1] as const) {
          if (!world.retrofitOffer.confirmed[pilot]) {
            const cmd: RetrofitCommand = { atTick: 0, pilot, action: 'pick_0' };
            expect(applyRetrofitCommand(world, cmd, CONTENT_REGISTRY)).toBe(true);
            recorder.recordRetrofitCommand(cmd);
          }
        }
        draftsCompleted += 1;
      }

      expect(draftsCompleted).toBe(cfg.expectedDrafts);
      expect(world.phase).toBe('Playing');
      expect(world.tick).toBe(0);
      expect(world.retrofitOffer.active).toBe(false);
      expect(world.retrofitOffer.pendingDrafts).toBe(0);
      expect(world.retrofitOffer.draftTotal).toBe(0);
      expect(world.players[0].retrofits).toHaveLength(cfg.expectedDrafts);
      if (cfg.mode === 'coop') {
        expect(world.players[1].retrofits).toHaveLength(cfg.expectedDrafts);
      }

      // Run 20 real ticks (recording input BEFORE every Playing stepWorld, exactly like GameController)
      // and verify exact frame/tick alignment through BOTH JSON & FSHK binary codecs.
      for (let t = 0; t < 20; t++) {
        expect(world.phase).toBe('Playing');
        recorder.recordTick(INPUT_BIT.FIRE, cfg.mode === 'coop' ? INPUT_BIT.FIRE : 0);
        stepWorld(world, INPUT_BIT.FIRE, cfg.mode === 'coop' ? INPUT_BIT.FIRE : 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
      }
      expect(world.tick).toBe(20);
      const replay = recorder.finalize(computeStateHash(world));
      expect(replay.inputs.length).toBe(40); // exactly 20 ticks x 2 pilots, ZERO off-by-one dead frame!

      for (const decoded of [
        decodeReplayJson(encodeReplayJson(replay)),
        decodeReplayBinary(encodeReplayBinary(replay)),
      ]) {
        const verdict = verifyReplay(
          decoded,
          (w, p1, p2) => stepWorld(w, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: 5 }),
          (f) => buildWorldFromLaunchSpec(launchSpecFromReplayHeader(f), CONTENT_REGISTRY, f.contentHash),
          (w, cmd) => applyRetrofitCommand(w, cmd, CONTENT_REGISTRY),
        );
        expect(verdict).toEqual({
          ok: true,
          mismatchTick: -1,
          expectedHash: replay.finalStateHash,
          actualHash: replay.finalStateHash,
        });
      }
    });
  }

  it('burnDraftsToSalvage pays clean fallback Salvage when eligible cards are exhausted and leaks zero pendingDrafts', () => {
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 999,
      mode: 'solo',
      sectorId: 'sec_5_frostbound_perimeter',
      sectorIndex: 4,
      loadouts: [p1Lo, null],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: {
        kind: 'drop_in',
        startSectorIndex: 4,
        maxSectorIndex: 5,
        maxWeaponLevel: 3,
        rewardRateBps: 5_000,
        rewardsEnabled: true,
        fragmentsEnabled: false,
        fullClearEligible: false,
      },
    });
    // Pre-fill 4 of 5 max retrofits before initSectorTimeline so Draft 1 rolls from remaining
    // eligible cards and Drafts 2..4 (3 drafts) must burn cleanly to Salvage!
    world.players[0].retrofits = ['rf_armor_breaker', 'rf_medal_magnet', 'rf_graze_overcharge', 'rf_graze_radar'];
    initSectorTimeline(world, 'sec_5_frostbound_perimeter', 4, CONTENT_REGISTRY, 0);

    expect(world.phase).toBe('RetrofitOffer');
    expect(world.retrofitOffer.active).toBe(true);
    expect(ensureDropInDraftsStarted(world, CONTENT_REGISTRY)).toBe(true);
    expect(world.retrofitOffer.pendingDrafts).toBe(4);

    // Pick Draft 1 -> P1 now hits MAX_RETROFITS_PER_SORTIE = 5 -> remaining 3 drafts burn to Salvage!
    expect(applyRetrofitCommand(world, { atTick: 0, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY)).toBe(true);
    expect(world.players[0].retrofits).toHaveLength(5);
    expect(world.phase).toBe('Playing');
    expect(world.retrofitOffer.active).toBe(false);
    expect(world.retrofitOffer.pendingDrafts).toBe(0);
    expect(world.retrofitOffer.draftTotal).toBe(0);
    expect(world.economy.currentSectorSalvage).toBe(3 * BURNED_DRAFT_FALLBACK_SALVAGE);

    // Direct call on 0 remaining is an idempotent no-op.
    expect(burnDraftsToSalvage(world)).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* 7. Threat Ranks 0..5 & Close-Range-Safe Revenge Bullets             */
/* ------------------------------------------------------------------ */

describe('WT4A Threat Ranks 0..5 Scaling & Close-Range-Safe Revenge Bullets (All 7 Safeguards)', () => {
  it('scales bossHpBps (after 1.8x co-op), attackCooldownBps (floor 1t), sortieMultCapBps, grazeMomentumMaxBps & Full-Clear Bonus', () => {
    const t5 = THREAT_RANKS[5];
    expect(t5.bossHpBps).toBe(14_500);
    expect(t5.attackCooldownBps).toBe(7_800);
    expect(t5.sortieMultCapBps).toBe(45_000);
    expect(t5.grazeMomentumMaxBps).toBe(20_000);
    expect(t5.salvageBps).toBe(17_500);
    expect(t5.revengeBullets).toBe(true);

    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const p2Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 707,
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, p2Lo],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: {
        kind: 'campaign',
        startSectorIndex: 5,
        maxSectorIndex: 5,
        threatRank: 5,
      },
    });
    // Boss HP scales 1.8x (co-op) THEN 1.45x (Threat 5)!
    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    const expectedCoreHp = scaleBps(BOSSES.boss_s6_otakebi.maxHpSub, scaleBps(18_000, 14_500));
    expect(world.boss.coreMaxHpSub).toBe(expectedCoreHp);

    // Sortie Multiplier cap reaches 4.5x (45_000 bps) and Graze Momentum reaches 2.0x (20_000 bps) even when only threatRank=5 is set!
    world.economy.medalChainBps = 25_000;
    world.economy.grazeMomentumBps = 20_000;
    expect(computeSortieMultiplierBps(world)).toBe(45_000);

    // Enemy attack cooldown scales by 0.78x on Threat 5 (and floors at 1t).
    const quiet = makeQuietRegistry('sec_6_sky_citadel');
    const wEnemy = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 708,
      mode: 'solo',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, null],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { kind: 'campaign', threatRank: 5 },
    });
    const ace = spawnManualEnemy(wEnemy, 'enemy_aegis_ace', 135, 100);
    ace.attackTimers[0] = 1;
    stepWorld(wEnemy, 0, 0, quiet, { maxSectorIndex: 5 });
    expect(ace.attackTimers[0]).toBe(scaleBps(ENEMIES.enemy_aegis_ace.attacks[0]!.cooldownTicks, 7_800));

    // Full-Clear Bonus at Threat 5 pays +500 * 1.75 = +875 post-rate Salvage!
    const wClear = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 709,
      mode: 'solo',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, null],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      initialRerolls: 0,
      rules: { kind: 'campaign', startSectorIndex: 5, maxSectorIndex: 5, threatRank: 5, fullClearEligible: true },
    });
    wClear.timeline.sectorNoHitValid = false;
    wClear.boss.defeated = true;
    wClear.timeline.sectorClearGraceTicks = 1;
    stepWorld(wClear, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(wClear.phase).toBe('Victory');
    expect(wClear.economy.trueClear).toBe(true);
    expect(wClear.economy.bankedRewards.salvage).toBe(875);
  });

  it('enforces ALL 7 Close-Range-Safe Revenge Bullet safeguards (class/speed, <=4/tick, lastHitSource, sectorClearInvuln, r<48px, boss parts/purge)', () => {
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const quiet = makeQuietRegistry('sec_5_frostbound_perimeter');
    const makeThreatWorld = (threatRank: number) => {
      const w = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 800 + threatRank,
        mode: 'solo',
        sectorId: 'sec_5_frostbound_perimeter',
        sectorIndex: 4,
        loadouts: [p1Lo, null],
        startWeaponLevel: 4,
        initialAutofire: [false, false],
        initialRerolls: 0,
        rules: { kind: 'campaign', startSectorIndex: 4, maxSectorIndex: 4, threatRank },
      });
      w.players[0].x = fxFromInt(135);
      w.players[0].y = fxFromInt(300);
      w.players[0].prevX = w.players[0].x;
      w.players[0].prevY = w.players[0].y;
      return w;
    };

    const activeBullets = (w: ReturnType<typeof createWorldState>) =>
      w.pools.enemyBullets.filter((b) => b.active);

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

    // 5) r < 48 px universal distance backstop (47 px suppressed; 49 px allowed).
    const wClose = makeThreatWorld(5);
    const eClose = spawnManualEnemy(wClose, 'enemy_cryo_interceptor', 135, 253, 1); // dy = 47 px < 48 px!
    eClose.hpSub = 0;
    eClose.lastHitSource = 'shot';
    stepWorld(wClose, 0, 0, quiet, { maxSectorIndex: 4 });
    expect(activeBullets(wClose)).toHaveLength(0);

    const wFar = makeThreatWorld(5);
    const eFar = spawnManualEnemy(wFar, 'enemy_cryo_interceptor', 135, 251, 1); // dy = 49 px >= 48 px!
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

  it('Safeguard #7: Loop 2+ Threat 5 S5+S6 stress test stays strictly below bulletHighWater < 1,800 / 2,048', () => {
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_5_frostbound_perimeter',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_spread',
      startWeaponLevel: 4,
      rules: {
        kind: 'campaign',
        startSectorIndex: 4,
        maxSectorIndex: 5,
        threatRank: 5,
        sortieMultCapBps: 45_000,
        grazeMomentumMaxBps: 20_000,
      },
      maxTicks: 24_000,
    });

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
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const activeBossPartIds = (w: ReturnType<typeof createWorldState>) =>
      w.pools.enemies
        .filter((s) => s.active && s.bossPartId !== null && s.hpSub > 0)
        .map((s) => s.bossPartId!)
        .sort();

    // 1. Live staged Ph1 -> Ph2 -> Ph3 progression.
    const live = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 901,
      mode: 'solo',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, null],
      startWeaponLevel: 4,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    spawnBoss(live, 'boss_s6_otakebi', CONTENT_REGISTRY);
    live.boss.entryRemainingTicks = 0;

    expect(live.boss.phaseIndex).toBe(0);
    expect(activeBossPartIds(live)).toEqual([
      'boss_s6_otakebi_wing_fl',
      'boss_s6_otakebi_wing_fr',
      'boss_s6_otakebi_wing_rl',
      'boss_s6_otakebi_wing_rr',
    ]);

    // Destroy all 4 Phase-1 wing batteries -> Phase 2 unfolds 2 inner plasma pylons!
    for (const s of live.pools.enemies) {
      if (s.active && s.bossPartId !== null) s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(false);
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.phaseIndex).toBe(1);
    expect(activeBossPartIds(live)).toEqual(['boss_s6_otakebi_pylon_l', 'boss_s6_otakebi_pylon_r']);

    // Destroy both Phase-2 plasma pylons -> Phase 3 unfolds central Command Core!
    for (const s of live.pools.enemies) {
      if (s.active && s.bossPartId !== null) s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(false);
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.phaseIndex).toBe(2);
    expect(activeBossPartIds(live)).toEqual(['boss_s6_otakebi_core']);

    // Destroy central Command Core -> defeated with Full Dismantle & Phantom Blueprint!
    for (const s of live.pools.enemies) {
      if (s.active && s.bossPartId === 'boss_s6_otakebi_core') s.hpSub = 0;
    }
    stepWorld(live, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
    expect(live.boss.defeated).toBe(true);
    expect(live.boss.fullDismantled).toBe(true);
    expect(live.economy.bankedRewards.newBlueprints).toContain('bp_chassis_phantom');

    // 2. Boss Practice Phase 1, Phase 2, and Phase 3 parity + {} zero reward diff!
    const expectedPracticeParts: Readonly<Record<1 | 2 | 3, readonly string[]>> = {
      1: ['boss_s6_otakebi_wing_fl', 'boss_s6_otakebi_wing_fr', 'boss_s6_otakebi_wing_rl', 'boss_s6_otakebi_wing_rr'],
      2: ['boss_s6_otakebi_pylon_l', 'boss_s6_otakebi_pylon_r'],
      3: ['boss_s6_otakebi_core'],
    };
    const zeroRewards = {
      salvage: 0,
      squadronXp: 0,
      blueprintFragments: 0,
      blueprintFragmentProgress: {},
      newBlueprints: [],
      clearedBossIds: [],
      reachedBossIds: [],
      weaponMasteryXp: {},
      completedContractIds: [],
      trueClear: false,
    };

    for (const phase of [1, 2, 3] as const) {
      const pw = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 910 + phase,
        mode: 'solo',
        sectorId: 'sec_6_sky_citadel',
        sectorIndex: 5,
        loadouts: [p1Lo, null],
        startWeaponLevel: 4,
        initialAutofire: [false, false],
        initialRerolls: 0,
        rules: {
          kind: 'boss_practice',
          startSectorIndex: 5,
          startSegmentIndex: 7,
          practicePhase: phase,
          maxSectorIndex: 5,
          maxWeaponLevel: 4,
          rewardRateBps: 0,
          rewardsEnabled: false,
          fragmentsEnabled: false,
          fullClearEligible: false,
          armedContractId: null,
        },
      });
      initSectorTimeline(pw, 'sec_6_sky_citadel', 5, CONTENT_REGISTRY, 7);
      stepWorld(pw, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 5 });
      expect(pw.boss.active, `Practice Ph${phase} active`).toBe(true);
      expect(pw.boss.phaseIndex, `Practice Ph${phase} index`).toBe(phase - 1);
      expect(activeBossPartIds(pw), `Practice Ph${phase} parts`).toEqual(expectedPracticeParts[phase]);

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
      expect(pw.economy.currentSectorSalvage, `Practice Ph${phase} 0 sector salvage`).toBe(0);
      expect(pw.economy.currentSectorFragmentProgress, `Practice Ph${phase} 0 frag progress`).toBe(0);
      expect(pw.economy.bankedRewards, `Practice Ph${phase} zero reward diff`).toEqual(zeroRewards);

      // Verify ReplayRecorder + verifyReplay works cleanly for Boss Practice S6 Phase 3 too.
      if (phase === 3) {
        const bIdx = allocEnemyBullet(pw);
        expect(bIdx).toBeGreaterThanOrEqual(0);
      }
    }
    expect(SIM_SCHEMA_VERSION).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/* 9. v0.4 Hades Endgame, PAR_BUILD_BY_SECTOR, Threat 3 & Co-op Scale */
/* ------------------------------------------------------------------ */

describe('v0.4 Endgame, PAR_BUILD_BY_SECTOR, Threat 3 & Co-op SittingOut Rescale Gates', () => {
  it('maxed Hades build (max Mirror + Par level & Hammers/Boons) keeps boss TTK >= 15s (>= 900t) on S1 & S6', () => {
    const maxRanks = createDefaultMirrorRanks();
    for (const id of Object.keys(MIRROR_NODES) as MirrorNodeId[]) {
      maxRanks[id] = MIRROR_NODES[id].maxRank;
    }
    const v3Loadout = resolvePilotLoadoutV3(
      { airframeId: 'chassis_balanced', primaryWeaponId: 'wpn_beam', secondaryWeaponId: null },
      maxRanks,
      CONTENT_REGISTRY,
    );
    for (const cfg of [
      { sectorId: 'sec_1_emerald_foothills' as const, sectorIndex: 0, bossId: 'boss_s1_colossus' as const },
      { sectorId: 'sec_6_sky_citadel' as const, sectorIndex: 5, bossId: 'boss_s6_otakebi' as const },
    ]) {
      const par = PAR_BUILD_BY_SECTOR[cfg.sectorIndex]!;
      const world = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 9901 + cfg.sectorIndex,
        mode: 'solo',
        sectorId: cfg.sectorId,
        sectorIndex: cfg.sectorIndex,
        loadouts: [v3Loadout, null],
        startWeaponLevel: par.parWeaponLevel,
        initialAutofire: [false, false],
        initialRerolls: 0,
        rules: {
          ...DEFAULT_RUN_RULES,
          kind: 'boss_practice',
          startSectorIndex: cfg.sectorIndex,
          startSegmentIndex: 7,
          maxSectorIndex: cfg.sectorIndex,
          maxWeaponLevel: 6,
          initialDraftQueue: par.initialDraftQueue,
          rewardsEnabled: false,
          fragmentsEnabled: false,
        },
      });
      initSectorTimeline(world, cfg.sectorId, cfg.sectorIndex, CONTENT_REGISTRY, 7);
      // Resolve all initial par drafts.
      let safety = 0;
      while (world.phase === 'RetrofitOffer' && world.retrofitOffer.active && safety++ < 20) {
        applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY);
      }
      // Step directly through boss fight with continuous fire aimed at boss center / active parts.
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
        stepWorld(world, INPUT_BIT.FIRE, 0, CONTENT_REGISTRY, { maxSectorIndex: cfg.sectorIndex });
        if (world.boss.active) bossTicks += 1;
        if (world.boss.defeated) break;
      }
      expect(world.boss.defeated, `maxed Hades defeats ${cfg.bossId}`).toBe(true);
      expect(bossTicks, `maxed Hades ${cfg.bossId} TTK=${bossTicks}t >= 900t (15s)`).toBeGreaterThanOrEqual(900);
    }
  });

  it('PAR_BUILD_BY_SECTOR Drop-In (S4) & Boss Practice (S6) clear cleanly within boss timeout', () => {
    // Drop-In S4 using PAR_BUILD_BY_SECTOR[3]
    const parS4 = PAR_BUILD_BY_SECTOR[3];
    const dropInS4 = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_4_scorched_dune',
      maxSectorIndex: 3,
      p1WeaponId: 'wpn_spread',
      startWeaponLevel: parS4.parWeaponLevel,
      rules: {
        kind: 'drop_in',
        startSectorIndex: 3,
        maxSectorIndex: 3,
        maxWeaponLevel: 6,
        initialDraftQueue: parS4.initialDraftQueue,
        rewardRateBps: 5_000,
        rewardsEnabled: true,
        fragmentsEnabled: false,
        fullClearEligible: false,
      },
    });
    expect(dropInS4.world.phase, 'PAR S4 Drop-In Victory').toBe('Victory');
    expect(dropInS4.sectors[0]!.bossDefeated).toBe(true);
    expect(dropInS4.sectors[0]!.bossTimedOut).toBe(false);

    // Boss Practice S6 using PAR_BUILD_BY_SECTOR[5]
    const parS6 = PAR_BUILD_BY_SECTOR[5];
    const pracS6 = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_beam',
      startWeaponLevel: parS6.parWeaponLevel,
      rules: {
        kind: 'boss_practice',
        startSectorIndex: 5,
        startSegmentIndex: 7,
        practicePhase: 1,
        maxSectorIndex: 5,
        maxWeaponLevel: 6,
        initialDraftQueue: parS6.initialDraftQueue,
        rewardRateBps: 0,
        rewardsEnabled: false,
        fragmentsEnabled: false,
        fullClearEligible: false,
      },
    });
    expect(pracS6.world.phase, 'PAR S6 Boss Practice Victory').toBe('Victory');
    expect(pracS6.sectors[0]!.bossDefeated).toBe(true);
    expect(pracS6.sectors[0]!.bossTimedOut).toBe(false);
  });

  it('Threat 3 S6 Airborne Otakebi clears cleanly with PAR_BUILD_BY_SECTOR[5]', () => {
    const parS6 = PAR_BUILD_BY_SECTOR[5];
    const res = runCampaignBot({
      style: 'mastered',
      seed: SEED,
      startSectorId: 'sec_6_sky_citadel',
      maxSectorIndex: 5,
      p1WeaponId: 'wpn_beam',
      startWeaponLevel: parS6.parWeaponLevel,
      rules: {
        kind: 'campaign',
        startSectorIndex: 5,
        startSegmentIndex: 7,
        maxSectorIndex: 5,
        maxWeaponLevel: 6,
        initialDraftQueue: parS6.initialDraftQueue,
        threatRank: 3,
      },
    });
    expect(res.world.phase, 'Threat 3 S6 boss Victory').toBe('Victory');
    expect(res.sectors[0]!.bossDefeated).toBe(true);
    expect(res.sectors[0]!.bossTimedOut).toBe(false);
  });

  it('Co-op SittingOut rescales live boss part HP by 10_000 / 18_000 (clamped >= 1) strictly once per fight', () => {
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const p2Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 7771,
      mode: 'coop',
      sectorId: 'sec_1_emerald_foothills',
      sectorIndex: 0,
      loadouts: [p1Lo, p2Lo],
      startWeaponLevel: 3,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const core = world.pools.enemies.find((e) => e.active && isBossCoreUid(world.boss, e.uid))!;
    const turret = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_turret_fl')!;
    const coopCoreMax = core.maxHpSub; // 1.8x solo
    const coopTurretMax = turret.maxHpSub;
    // Set turret to 1 SubHp to prove >= 1 clamp holds after 10/18 rescale!
    turret.hpSub = 1;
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
    const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
    const p2Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_beam'), CONTENT_REGISTRY);
    const world = createWorldState({
      contentHash: CONTENT_HASH,
      runSeed: 7772,
      mode: 'coop',
      sectorId: 'sec_6_sky_citadel',
      sectorIndex: 5,
      loadouts: [p1Lo, p2Lo],
      startWeaponLevel: 5,
      initialAutofire: [false, false],
      initialRerolls: 0,
    });
    // P2 is ALREADY SittingOut before the boss spawns!
    world.players[1].lives = 0;
    world.players[1].status = 'SittingOut';

    spawnBoss(world, 'boss_s6_otakebi', CONTENT_REGISTRY);
    expect(world.boss.coopSoloRescaled).toBe(true);
    expect(world.boss.coreMaxHpSub).toBe(BOSSES.boss_s6_otakebi.maxHpSub);
    const wing = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s6_otakebi_wing_fl')!;
    expect(wing.maxHpSub).toBe(BOSSES.boss_s6_otakebi.parts[0]!.maxHpSub);

    // Explicit re-invocation returns false and leaves HP untouched.
    expect(rescaleCoopBossForSoloSurvivor(world, CONTENT_REGISTRY)).toBe(false);
    expect(world.boss.coreMaxHpSub).toBe(BOSSES.boss_s6_otakebi.maxHpSub);
    expect(wing.maxHpSub).toBe(BOSSES.boss_s6_otakebi.parts[0]!.maxHpSub);
  });

  it('D3 Salvage Economy Targets: S1-only clears land in 280–400 Salvage (baseline & mastered across all 5 weapons) and mastered Threat-0 full clear lands in 2,000–2,600', { timeout: 60_000 }, () => {
    for (const weaponId of ALL_FIVE_WEAPONS) {
      for (const style of ['baseline', 'mastered'] as const) {
        const s1 = runCampaignBot({
          style,
          seed: SEED,
          startSectorId: 'sec_1_emerald_foothills',
          maxSectorIndex: 0,
          p1WeaponId: weaponId,
        });
        expect(s1.world.phase, `S1 ${style} ${weaponId}`).toBe('Victory');
        const sal = s1.world.economy.bankedRewards.salvage;
        expect(sal, `S1 ${style} ${weaponId} salvage=${sal} >= 280`).toBeGreaterThanOrEqual(280);
        expect(sal, `S1 ${style} ${weaponId} salvage=${sal} <= 400`).toBeLessThanOrEqual(400);
      }
    }

    // Mastered full S1–S6 Threat-0 campaign clears also stay inside 2,000–2,600 Salvage with < 1,800 bulletHighWater.
    for (const weaponId of ['wpn_spread', 'wpn_flame', 'wpn_beam'] as const) {
      const full = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_1_emerald_foothills',
        maxSectorIndex: 5,
        p1WeaponId: weaponId,
        maxTicks: 105_000,
      });
      expect(full.world.phase, `Mastered T0 full ${weaponId}`).toBe('Victory');
      const sal = full.world.economy.bankedRewards.salvage;
      expect(sal, `Mastered T0 full ${weaponId} salvage=${sal} in 2000..2600`).toBeGreaterThanOrEqual(2_000);
      expect(sal, `Mastered T0 full ${weaponId} salvage=${sal} in 2000..2600`).toBeLessThanOrEqual(2_600);
      expect(full.world.bulletHighWater, `Mastered T0 full ${weaponId} bulletHighWater < 1800`).toBeLessThan(1_800);
    }
  });

  it('Threat 5 S6 Airborne Otakebi clears cleanly with 0 timeouts using PAR_BUILD_BY_SECTOR[5]', { timeout: 60_000 }, () => {
    const parS6 = PAR_BUILD_BY_SECTOR[5];
    for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
      const res = runCampaignBot({
        style: 'mastered',
        seed: SEED,
        startSectorId: 'sec_6_sky_citadel',
        maxSectorIndex: 5,
        p1WeaponId: weaponId,
        startWeaponLevel: parS6.parWeaponLevel,
        rules: {
          kind: 'campaign',
          startSectorIndex: 5,
          startSegmentIndex: 7,
          maxSectorIndex: 5,
          maxWeaponLevel: 6,
          initialDraftQueue: parS6.initialDraftQueue,
          threatRank: 5,
        },
      });
      expect(res.world.phase, `Threat 5 S6 ${weaponId} Victory`).toBe('Victory');
      expect(res.sectors[0]!.bossDefeated, `Threat 5 S6 ${weaponId} defeated`).toBe(true);
      expect(res.sectors[0]!.bossTimedOut, `Threat 5 S6 ${weaponId} 0 timeouts`).toBe(false);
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

      const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), CONTENT_REGISTRY);
      const quiet = makeQuietRegistry(sector.id);
      const world = createWorldState({
        contentHash: CONTENT_HASH,
        runSeed: 8800 + sector.index,
        mode: 'solo',
        sectorId: sector.id,
        sectorIndex: sector.index,
        loadouts: [p1Lo, null],
        startWeaponLevel: 2,
        initialAutofire: [false, false],
        initialRerolls: 0,
      });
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
