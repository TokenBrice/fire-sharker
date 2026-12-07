/**
 * Boss Budget & Cluster Delivered-DPS Gates (split from `tests/content/budgets.test.ts`
 * in Wave 0 so WT1A weapon budgets and WT2A boss budgets have disjoint ownership).
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { MASTERY_TREES } from '@content/mastery';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import {
  BGM_BOSS_SECTOR,
  type BossId,
  type ContentRegistry,
  type EvolutionId,
  type ModuleId,
  type ModuleSlot,
  type ModuleTier,
  type SectorDef,
  type WeaponId,
} from '@content/types';
import { PLAYFIELD_W_FX } from '@sim/constants';
import { divTrunc, fxFromInt, fxWithinRadius } from '@sim/math/fixed';
import { allocBossEnemy, allocEnemy, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { resolvePlayerLoadout } from '@sim/systems/progression';

const TARGET_R_PX = 16;
const TARGET_HP_SUB = 2_000_000_000;
const SWEEP_WINDOW_TICKS = 600;
const SWEEP_DRAIN_TICKS = 240;

const WEAPON_IDS: readonly WeaponId[] = ['wpn_beam', 'wpn_flame', 'wpn_spread'];
const LEVELS: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector1',
  bossTrackId: BGM_BOSS_SECTOR,
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const STATIONARY_BOSSES: ContentRegistry['bosses'] = Object.fromEntries(
  Object.entries(CONTENT_REGISTRY.bosses).map(([id, def]) => [
    id,
    {
      ...def,
      motion: { kind: 'patrol_sine' as const, amplitudeFx: 0, periodTicks: 512 },
      phases: def.phases.map((p) => ({
        ...p,
        motion: undefined,
        coreAttacks: [],
        spawnEvents: [],
        summons: undefined,
        tetherAttack: undefined,
        partShutterCycle: undefined,
        windEvent: undefined,
      })),
    },
  ]),
) as unknown as ContentRegistry['bosses'];

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  bosses: STATIONARY_BOSSES,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

function makeLoadout(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  modules: Partial<Record<ModuleSlot, { moduleId: ModuleId; tier: ModuleTier }>> = {},
): PilotLoadout {
  return {
    airframeId: 'chassis_balanced',
    primaryWeaponId: weaponId,
    primaryEvolutionId: evolutionId,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    modules: { shield_core: null, wingman: null, ordnance: null, avionics: null, ...modules },
  };
}

function evolutionsOf(weaponId: WeaponId): EvolutionId[] {
  return Object.values(CONTENT_REGISTRY.evolutions)
    .filter((e) => e.baseWeaponId === weaponId)
    .map((e) => e.id);
}

function fullMasteryFor(weaponId: WeaponId): SquadronSaveV2['weaponMastery'] {
  const tree = MASTERY_TREES[weaponId];
  const empty = { xp: 0, unlockedNodeIds: [] as string[] };
  return {
    wpn_spread: empty,
    wpn_flame: empty,
    wpn_beam: empty,
    wpn_seeker: empty,
    wpn_flamer: empty,
    [weaponId]: { xp: 1_500, unlockedNodeIds: tree.nodes.map((n) => n.id) },
  };
}

function anyActiveShot(world: WorldState): boolean {
  for (const s of world.pools.playerShots) if (s.active) return true;
  return false;
}

function spawnStationaryTarget(world: WorldState, distancePx: number, radiusPx: number = TARGET_R_PX): EnemySlot {
  const p1 = world.players[0];
  const index = allocEnemy(world);
  const target = world.pools.enemies[index] as EnemySlot;
  target.enemyId = null;
  target.layer = 'ground';
  target.path = 'straight';
  target.x = p1.x;
  target.y = p1.y - fxFromInt(distancePx);
  target.spawnX = target.x;
  target.spawnY = target.y;
  target.hpSub = TARGET_HP_SUB;
  target.maxHpSub = TARGET_HP_SUB;
  target.radiusFx = fxFromInt(radiusPx);
  target.attackTimers.length = 0;
  return target;
}

function measureDistanceSweepSub(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  level: 1 | 2 | 3 | 4,
  distancePx: number,
  maxMastery: boolean,
): number {
  const loadout = makeLoadout(weaponId, evolutionId);
  const resolved = resolvePlayerLoadout(
    loadout,
    CONTENT_REGISTRY,
    maxMastery ? { weaponMastery: fullMasteryFor(weaponId) } : { masteryBps: 0 },
  );
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 11,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
  const target = spawnStationaryTarget(world, distancePx, TARGET_R_PX);
  const hp0 = target.hpSub;
  for (let t = 0; t < SWEEP_WINDOW_TICKS; t++) stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
  for (let t = 0; t < SWEEP_DRAIN_TICKS; t++) {
    if (!anyActiveShot(world) && target.burnTicks <= 0) break;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
  }
  return hp0 - target.hpSub;
}

interface BossClusterSample {
  readonly bossSub: number;
  readonly escortSub: number;
  readonly totalSub: number;
}

interface BossClusterConfig {
  readonly label: string;
  readonly bossId: BossId;
  readonly phaseIndex?: 0 | 1 | 2;
  readonly aimOffsetsPx: readonly number[];
  readonly escortAimOffsetsPx: readonly number[];
  readonly escortOffsets: readonly (readonly [number, number, 'air' | 'ground'])[];
}

const BOSS_CLUSTER_CONFIGS: readonly BossClusterConfig[] = [
  {
    label: 'boss_s1_colossus',
    bossId: 'boss_s1_colossus',
    aimOffsetsPx: [-56, -24, -10, 0, 10, 23, 55],
    escortAimOffsetsPx: [-56, 55],
    escortOffsets: [
      [-56, 14, 'air'],
      [55, 14, 'air'],
      [0, 42, 'ground'],
    ],
  },
  {
    label: 'boss_s2_dreadnought',
    bossId: 'boss_s2_dreadnought',
    aimOffsetsPx: [-66, -36, -20, -10, 0, 10, 20, 36, 66],
    escortAimOffsetsPx: [-66, 66],
    escortOffsets: [
      [-66, 18, 'air'],
      [66, 18, 'air'],
      [0, -44, 'ground'],
    ],
  },
  {
    label: 'boss_s3_rail_fortress',
    bossId: 'boss_s3_rail_fortress',
    aimOffsetsPx: [-58, -28, -20, -10, 0, 10, 20, 28, 58],
    escortAimOffsetsPx: [-58, 58],
    escortOffsets: [
      [-58, 20, 'air'],
      [58, 20, 'air'],
      [0, 44, 'ground'],
    ],
  },
  {
    label: 'boss_s4_twin_leviathan',
    bossId: 'boss_s4_twin_leviathan',
    aimOffsetsPx: [-72, -46, -34, -20, -10, 0, 10, 20, 34, 46, 72],
    escortAimOffsetsPx: [-72, -34, 72],
    escortOffsets: [
      [-72, 18, 'air'],
      [-34, 14, 'air'],
      [72, 18, 'air'],
      [0, -40, 'ground'],
    ],
  },
  {
    label: 'boss_s5_cryo_carrier',
    bossId: 'boss_s5_cryo_carrier',
    aimOffsetsPx: [-64, -34, -20, -18, -10, 0, 10, 18, 20, 34, 64],
    escortAimOffsetsPx: [-64, 34, 64],
    escortOffsets: [
      [-64, 18, 'air'],
      [64, 18, 'air'],
      [0, 42, 'ground'],
      [34, 44, 'air'],
      [34, 70, 'air'],
    ],
  },
  {
    label: 'boss_s6_otakebi (Phase 1 wings)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 0,
    aimOffsetsPx: [-76, -52, -26, -20, -10, 0, 10, 20, 26, 52, 76],
    escortAimOffsetsPx: [-76, 52, 76],
    escortOffsets: [
      [-76, 16, 'air'],
      [76, 16, 'air'],
      [52, 44, 'air'],
      [52, 70, 'air'],
    ],
  },
  {
    label: 'boss_s6_otakebi (Phase 2 pylons)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 1,
    aimOffsetsPx: [-52, -26, -20, -10, 0, 10, 20, 26, 52],
    escortAimOffsetsPx: [-52, 26, 52],
    escortOffsets: [
      [-52, 16, 'air'],
      [52, 16, 'air'],
      [26, 34, 'air'],
      [26, 58, 'air'],
    ],
  },
  {
    label: 'boss_s6_otakebi (Phase 3 core)',
    bossId: 'boss_s6_otakebi',
    phaseIndex: 2,
    aimOffsetsPx: [-30, -20, -10, 0, 10, 14, 20, 30],
    escortAimOffsetsPx: [-30, 14, 30],
    escortOffsets: [
      [-30, 12, 'air'],
      [30, 12, 'air'],
      [14, 28, 'air'],
      [14, 52, 'air'],
    ],
  },
];

function measureBossClusterSub(
  weaponId: WeaponId,
  evolutionId: EvolutionId | null,
  level: 1 | 2 | 3 | 4,
  maxMastery: boolean,
  aimOffsetPx: number,
  wingmanMod?: { moduleId: ModuleId; tier: ModuleTier },
  clusterCfg: BossClusterConfig = BOSS_CLUSTER_CONFIGS[0]!,
): BossClusterSample {
  const loadout = makeLoadout(weaponId, evolutionId, wingmanMod !== undefined ? { wingman: wingmanMod } : {});
  const resolved = resolvePlayerLoadout(
    loadout,
    CONTENT_REGISTRY,
    maxMastery ? { weaponMastery: fullMasteryFor(weaponId) } : { masteryBps: 0 },
  );
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 22,
    mode: 'solo',
    sectorId: 'sec_1_emerald_foothills',
    sectorIndex: 0,
    loadouts: [resolved, null],
    startWeaponLevel: level,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
  const p1 = world.players[0];
  const bossDef = BOSSES[clusterCfg.bossId];
  const bossX = divTrunc(PLAYFIELD_W_FX, 2);
  const bossY = bossDef.hoverYFx;
  p1.x = bossX + fxFromInt(aimOffsetPx);
  p1.y = bossY + fxFromInt(120);
  p1.prevX = p1.x;
  p1.prevY = p1.y;

  const activeParts =
    clusterCfg.phaseIndex === undefined
      ? bossDef.parts
      : bossDef.parts.filter((part) => (part.activeFromPhase ?? 0) === clusterCfg.phaseIndex);
  const partSlots: EnemySlot[] = [];
  let hardpointCount = 0;
  for (const part of activeParts) {
    const idx = allocBossEnemy(world);
    const slot = world.pools.enemies[idx] as EnemySlot;
    slot.bossPartId = part.id;
    slot.layer = bossDef.layer;
    slot.x = bossX + part.offsetXFx;
    slot.y = bossY + part.offsetYFx;
    slot.spawnX = slot.x;
    slot.spawnY = slot.y;
    slot.hpSub = TARGET_HP_SUB;
    slot.maxHpSub = TARGET_HP_SUB;
    slot.armorBps = part.armorBps;
    slot.radiusFx = part.hitboxRadiusFx;
    slot.path = 'straight';
    slot.stateParam = part.armorGroup;
    slot.shutterOpen = true;
    slot.attackTimers.length = 0;
    if (part.role === 'core') {
      if (world.boss.coreUid < 0) world.boss.coreUid = slot.uid;
      world.boss.coreUids.push(slot.uid);
    } else {
      hardpointCount += 1;
    }
    partSlots.push(slot);
  }
  world.boss.active = true;
  world.boss.bossId = bossDef.id;
  world.boss.phaseIndex = clusterCfg.phaseIndex ?? 0;
  world.boss.x = bossX;
  world.boss.y = bossY;
  world.boss.entryRemainingTicks = 0;
  world.boss.totalHardpoints = hardpointCount;

  const escortSlots: EnemySlot[] = [];
  for (const [dxPx, dyPx, layer] of clusterCfg.escortOffsets) {
    const idx = allocEnemy(world);
    const escort = world.pools.enemies[idx] as EnemySlot;
    escort.layer = layer;
    escort.path = 'straight';
    escort.x = bossX + fxFromInt(dxPx);
    escort.y = bossY + fxFromInt(dyPx);
    escort.spawnX = escort.x;
    escort.spawnY = escort.y;
    escort.hpSub = TARGET_HP_SUB;
    escort.maxHpSub = TARGET_HP_SUB;
    escort.radiusFx = fxFromInt(12);
    escort.attackTimers.length = 0;
    escortSlots.push(escort);
  }

  const bossHpBefore = partSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const escortHpBefore = escortSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const arcRangeFx = fxFromInt(56);
  for (let t = 0; t < SWEEP_WINDOW_TICKS; t++) {
    world.boss.x = bossX;
    world.boss.y = bossY;
    world.boss.elapsedTicks = 0;
    world.boss.motionState.waypointIndex = 0;
    world.boss.motionState.dwellTicks = 999;
    world.boss.motionState.phaseAng = 0;
    stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    if (t === 0) {
      expect(world.boss.y).toBe(bossY);
      expect(p1.y - world.boss.y).toBe(fxFromInt(120));
      for (const escort of escortSlots) {
        const within56 = partSlots.some((part) => fxWithinRadius(escort.x, escort.y, part.x, part.y, arcRangeFx));
        expect(within56, `${clusterCfg.label} escort anchored within 56 px of boss part during runtime collision`).toBe(true);
      }
    }
    for (let k = 0; k < partSlots.length; k++) {
      const slot = partSlots[k]!;
      slot.attackTimers.length = 0;
    }
    for (const b of world.pools.enemyBullets) b.active = false;
  }
  for (let t = 0; t < 180; t++) {
    const anyNapalm = world.pools.hazards.some((h) => h.active && h.kind === 'napalm');
    if (
      !anyActiveShot(world) &&
      !anyNapalm &&
      partSlots.every((p) => p.burnTicks <= 0) &&
      escortSlots.every((e) => e.burnTicks <= 0)
    ) {
      break;
    }
    world.boss.x = bossX;
    world.boss.y = bossY;
    world.boss.elapsedTicks = 0;
    world.boss.motionState.dwellTicks = 999;
    world.boss.motionState.phaseAng = 0;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
    for (const b of world.pools.enemyBullets) b.active = false;
  }
  const bossSub = bossHpBefore - partSlots.reduce((sum, s) => sum + s.hpSub, 0);
  const escortSub = escortHpBefore - escortSlots.reduce((sum, s) => sum + s.hpSub, 0);
  return { bossSub, escortSub, totalSub: bossSub + escortSub };
}

describe('Boss Budget Gate — timeout band & S1–S6 Boss Cluster DPS sweep', () => {
  it('every boss in CONTENT_REGISTRY.bosses has timeoutTicks in 4_500..5_400 (75..90s)', () => {
    const bosses = Object.values(CONTENT_REGISTRY.bosses);
    expect(bosses.length).toBeGreaterThan(0);
    for (const boss of bosses) {
      expect(boss.timeoutTicks, boss.id).toBeGreaterThanOrEqual(4_500);
      expect(boss.timeoutTicks, boss.id).toBeLessThanOrEqual(5_400);
    }
  });

  for (const clusterCfg of BOSS_CLUSTER_CONFIGS) {
    it(`every weapon × evolution × Lv (1..4) × max Mastery stays <= 1.25x base against ${clusterCfg.label} runtime layout + <=56px escorts`, () => {
      const violations: string[] = [];
      for (const weaponId of WEAPON_IDS) {
        const evos: readonly (EvolutionId | null)[] = [null, ...evolutionsOf(weaponId)];
        for (const level of LEVELS) {
          const baseSamples = new Map<number, BossClusterSample>();
          let peakBaseBoss = 0;
          for (const aimOffsetPx of clusterCfg.aimOffsetsPx) {
            const base = measureBossClusterSub(weaponId, null, level, false, aimOffsetPx, undefined, clusterCfg);
            baseSamples.set(aimOffsetPx, base);
            if (base.bossSub > peakBaseBoss) peakBaseBoss = base.bossSub;
          }
          expect(peakBaseBoss, `${clusterCfg.label} base ${weaponId} Lv${level} peak boss hit`).toBeGreaterThan(0);

          for (const evoId of evos) {
            let peakEvoBoss = 0;
            for (const aimOffsetPx of clusterCfg.aimOffsetsPx) {
              const base = baseSamples.get(aimOffsetPx)!;
              const maxed = measureBossClusterSub(weaponId, evoId, level, true, aimOffsetPx, undefined, clusterCfg);
              if (maxed.bossSub > peakEvoBoss) peakEvoBoss = maxed.bossSub;

              if (base.bossSub >= peakBaseBoss * 0.5) {
                const bossRatio = maxed.bossSub / base.bossSub;
                if (bossRatio > 1.25) {
                  violations.push(
                    `boss ${weaponId}+${evoId ?? 'base'} Lv${level} aim=${aimOffsetPx}px ratio=${bossRatio.toFixed(4)} (${maxed.bossSub}/${base.bossSub})`,
                  );
                }
              }

              if (base.totalSub > 0) {
                const totalRatio = maxed.totalSub / base.totalSub;
                if (totalRatio > 1.25) {
                  violations.push(
                    `total ${weaponId}+${evoId ?? 'base'} Lv${level} aim=${aimOffsetPx}px ratio=${totalRatio.toFixed(4)} (${maxed.totalSub}/${base.totalSub})`,
                  );
                }
              }
            }
            const peakRatio = peakEvoBoss / peakBaseBoss;
            if (peakRatio > 1.25) {
              violations.push(
                `peak ${weaponId}+${evoId ?? 'base'} Lv${level} ratio=${peakRatio.toFixed(4)} (${peakEvoBoss}/${peakBaseBoss})`,
              );
            }
          }
        }
      }
      expect(violations, `${clusterCfg.label} cluster DPS violations`).toEqual([]);
    }, 60_000);
  }

  it('WT4-Rem P0-1: evol_beam_pierce stays strictly inside [0.80x, 1.25x] single-target and 2-escort column multi-target (unmastered & maxed)', () => {
    const s5Cfg = BOSS_CLUSTER_CONFIGS.find((c) => c.bossId === 'boss_s5_cryo_carrier')!;
    const s6Ph1Cfg = BOSS_CLUSTER_CONFIGS.find((c) => c.bossId === 'boss_s6_otakebi' && c.phaseIndex === 0)!;
    for (const level of LEVELS) {
      const baseSingle = measureDistanceSweepSub('wpn_beam', null, level, 144, false);
      const railSingleBase = measureDistanceSweepSub('wpn_beam', 'evol_beam_pierce', level, 144, false);
      const railSingleMax = measureDistanceSweepSub('wpn_beam', 'evol_beam_pierce', level, 144, true);
      expect(railSingleBase / baseSingle).toBeGreaterThanOrEqual(0.8);
      expect(railSingleBase / baseSingle).toBeLessThanOrEqual(1.25);
      expect(railSingleMax / baseSingle).toBeGreaterThanOrEqual(0.8);
      expect(railSingleMax / baseSingle).toBeLessThanOrEqual(1.25);

      for (const [cfg, aimPx] of [
        [s5Cfg, 34],
        [s6Ph1Cfg, 52],
      ] as const) {
        const baseCol = measureBossClusterSub('wpn_beam', null, level, false, aimPx, undefined, cfg);
        const railColBase = measureBossClusterSub('wpn_beam', 'evol_beam_pierce', level, false, aimPx, undefined, cfg);
        const railColMax = measureBossClusterSub('wpn_beam', 'evol_beam_pierce', level, true, aimPx, undefined, cfg);
        expect(railColBase.bossSub, `${cfg.label} Lv${level} pierces through escorts to hit boss`).toBeGreaterThan(0);
        expect(railColBase.totalSub / baseCol.totalSub).toBeGreaterThanOrEqual(0.8);
        expect(railColBase.totalSub / baseCol.totalSub).toBeLessThanOrEqual(1.25);
        expect(railColMax.totalSub / baseCol.totalSub).toBeGreaterThanOrEqual(0.8);
        expect(railColMax.totalSub / baseCol.totalSub).toBeLessThanOrEqual(1.25);
      }
    }
  });

  it('Prototype Flank Turrets and Prototype Micro-Missiles add strictly 0 boss-part DPS across S1–S6 boss clusters', () => {
    for (const clusterCfg of BOSS_CLUSTER_CONFIGS) {
      const aimX =
        clusterCfg.bossId === 'boss_s4_twin_leviathan'
          ? -34
          : clusterCfg.bossId === 'boss_s6_otakebi' && clusterCfg.phaseIndex === 0
            ? 52
            : clusterCfg.bossId === 'boss_s6_otakebi' && clusterCfg.phaseIndex === 1
              ? 26
              : 0;
      const baseSub = measureBossClusterSub('wpn_beam', 'evol_beam_arc', 4, true, aimX, undefined, clusterCfg).bossSub;
      const withFlank = measureBossClusterSub(
        'wpn_beam',
        'evol_beam_arc',
        4,
        true,
        aimX,
        { moduleId: 'mod_wing_flank_turrets', tier: 'prototype' },
        clusterCfg,
      ).bossSub;
      const withMissiles = measureBossClusterSub(
        'wpn_beam',
        'evol_beam_arc',
        4,
        true,
        aimX,
        { moduleId: 'mod_wing_micro_missile', tier: 'prototype' },
        clusterCfg,
      ).bossSub;
      expect(withFlank, `${clusterCfg.label} flank turrets`).toBe(baseSub);
      expect(withMissiles, `${clusterCfg.label} micro-missiles`).toBe(baseSub);
    }
  });
});
