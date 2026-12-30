import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { BossId, EnemyId } from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, PLAYFIELD_W_FX } from '@sim/constants';
import type { EnemySlot } from '@sim/state/pools';
import { collectHulls, hullDistancePx, pairKey, scanStageOverlaps } from './spawnSeparationScan';
import { createWorldState, DEFAULT_WORLD_RULES } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { computeCatapultSpawnX, spawnBoss, stepBossAI } from '@sim/systems/boss';
import { initSectorTimeline } from '@sim/systems/timeline';

describe('Spawn separation invariants', () => {
  const classicOrder = CONTENT_REGISTRY.classicSectorOrder ?? [];

  it.each(classicOrder)(
    'Classic %s has zero stacked enemy spawns (solo + co-op, Threat 5)',
    { timeout: 60_000 },
    (sectorId) => {
      expect(classicOrder.length).toBe(10);
      const violations = scanStageOverlaps(sectorId, classicOrder, [
        ['solo', [7]],
        ['coop', [7]],
      ]);
      expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    },
  );

  it('computeCatapultSpawnX handles 1, 2, 3, 6, and oversized sibling counts cleanly at left/center/right edges', () => {
    const marginFx = 2_048;
    const hullR = 2_816; // 11 px (torpedo bomber)
    const desiredStep = Math.min(7_168, Math.max(4_096, hullR * 2 + 1_024));

    for (const partXFx of [0, marginFx, Math.trunc(PLAYFIELD_W_FX / 2), PLAYFIELD_W_FX - marginFx, PLAYFIELD_W_FX]) {
      const single = computeCatapultSpawnX(partXFx, 1, 0, hullR);
      expect(single.spawnXFx).toBeGreaterThanOrEqual(marginFx);
      expect(single.spawnXFx).toBeLessThanOrEqual(PLAYFIELD_W_FX - marginFx);

      for (const count of [2, 3, 6, 16]) {
        const expectedStep = Math.min(desiredStep, Math.trunc((PLAYFIELD_W_FX - marginFx * 2) / (count - 1)));
        const xs = Array.from({ length: count }, (_, k) => computeCatapultSpawnX(partXFx, count, k, hullR).spawnXFx);
        for (const x of xs) {
          expect(x).toBeGreaterThanOrEqual(marginFx);
          expect(x).toBeLessThanOrEqual(PLAYFIELD_W_FX - marginFx);
        }
        for (let i = 1; i < xs.length; i++) {
          expect(xs[i]! - xs[i - 1]!, `count=${count} partX=${partXFx} xs=${xs.join(',')}`).toBeGreaterThanOrEqual(
            expectedStep - 1,
          );
        }
      }
    }
  });

  it('All boss spawnFromPart multi-add launches separate siblings cleanly across center/left/right positions', () => {
    const cases: Array<{
      bossId: BossId;
      phaseIndex: number;
      summonIndex: number;
      partId: string;
      enemyId: EnemyId;
      count: number;
    }> = [];

    for (const [bossId, bossDef] of Object.entries(CONTENT_REGISTRY.bosses)) {
      bossDef.phases.forEach((phase, phaseIndex) => {
        (phase.summons ?? []).forEach((summon, summonIndex) => {
          if (summon.spawnFromPart === true && summon.count >= 2 && summon.requiresPartId !== undefined) {
            cases.push({
              bossId: bossId as BossId,
              phaseIndex,
              summonIndex,
              partId: summon.requiresPartId,
              enemyId: summon.enemyId,
              count: summon.count,
            });
          }
        });
      });
    }

    // Confirm we actually discover the multi-add catapult summons (S2/S4/S5/S7/S8).
    expect(cases.length).toBeGreaterThanOrEqual(5);

    const marginFx = 2_048;
    for (const c of cases) {
      const bossDef = CONTENT_REGISTRY.bosses[c.bossId];
      const phase = bossDef.phases[c.phaseIndex]!;
      const summons = phase.summons ?? [];
      const def = CONTENT_REGISTRY.enemies[c.enemyId];
      const hullR = def.shotHitRadiusFx ?? def.hitboxRadiusFx;
      const desiredStepFx = Math.min(7_168, Math.max(4_096, hullR * 2 + 1_024));
      const maxFitStepFx = Math.trunc((PLAYFIELD_W_FX - marginFx * 2) / (c.count - 1));
      const expectedStepFx = Math.min(desiredStepFx, maxFitStepFx);

      for (const anchorXFx of [marginFx, Math.trunc(PLAYFIELD_W_FX / 2), PLAYFIELD_W_FX - marginFx]) {
        const practicePhase = Math.min(3, Math.max(1, c.phaseIndex + 1)) as 1 | 2 | 3;
        const world = createWorldState({
          mode: 'solo',
          weapons: ['wpn_spread', null],
          runSeed: 7,
          contentHash: CONTENT_HASH,
          sectorId: CONTENT_REGISTRY.sectorOrder[0]!,
          sectorIndex: 0,
          startWeaponLevel: 6,
          initialAutofire: [false, false],
          registry: CONTENT_REGISTRY,
          rules: { ...DEFAULT_WORLD_RULES, runKind: 'boss_practice', practicePhase, threatRank: 0 },
        });
        spawnBoss(world, c.bossId, CONTENT_REGISTRY);
        world.boss.entryRemainingTicks = 0;
        world.boss.y = 80 * FX_SCALE;
        world.boss.summonTimers = summons.map((_, idx) => (idx === c.summonIndex ? 1 : 9_999));

        const partSlot = world.pools.enemies.find((e) => e.active && e.bossPartId === c.partId);
        expect(partSlot, `part ${c.partId} active on ${c.bossId} ph${c.phaseIndex}`).toBeDefined();
        const deltaXFx = anchorXFx - partSlot!.x;
        world.boss.x += deltaXFx;
        for (let bi = 0; bi < world.boss.bodyXFx.length; bi++) world.boss.bodyXFx[bi]! += deltaXFx;
        partSlot!.x = anchorXFx;
        partSlot!.y = 80 * FX_SCALE;

        stepBossAI(world, CONTENT_REGISTRY);

        const adds = world.pools.enemies
          .slice(BOSS_RESERVED_SLOTS)
          .filter((e) => e.active && e.isBossAdd && e.enemyId === c.enemyId);

        expect(adds.length, `${c.bossId} ph${c.phaseIndex} summon#${c.summonIndex}`).toBeGreaterThanOrEqual(c.count);
        const xs = adds.map((a) => a.spawnX).sort((a, b) => a - b);
        for (const x of xs) {
          expect(x).toBeGreaterThanOrEqual(marginFx);
          expect(x).toBeLessThanOrEqual(PLAYFIELD_W_FX - marginFx);
        }
        for (let i = 1; i < xs.length; i++) {
          expect(
            xs[i]! - xs[i - 1]!,
            `${c.bossId} ph${c.phaseIndex} anchor=${anchorXFx} xs=${xs.join(',')}`,
          ).toBeGreaterThanOrEqual(expectedStepFx - 1);
        }
      }
    }
  });

  it(
    'Live boss catapult & escort adds stay separated through sustained flight (S2/S4/S4-enrage/S5/S6/S7/S8, solo + co-op)',
    { timeout: 60_000 },
    () => {
      const bossPhases: ReadonlyArray<{
        readonly bossId: BossId;
        readonly practicePhase: 1 | 2 | 3;
        readonly expectedIds: readonly EnemyId[];
        readonly killPartId?: string;
        readonly label: string;
      }> = [
        { bossId: 'boss_s2_dreadnought', practicePhase: 3, expectedIds: ['enemy_torpedo_bomber'], label: 'boss_s2_dreadnought ph3' },
        { bossId: 'boss_s4_twin_leviathan', practicePhase: 2, expectedIds: ['enemy_dune_skimmer'], label: 'boss_s4_twin_leviathan ph2' },
        {
          bossId: 'boss_s4_twin_leviathan',
          practicePhase: 2,
          expectedIds: ['enemy_dune_skimmer'],
          killPartId: 'boss_s4_twin_leviathan_core_l',
          label: 'boss_s4_twin_leviathan harpoon_overdrive',
        },
        { bossId: 'boss_s5_cryo_carrier', practicePhase: 2, expectedIds: ['enemy_cryo_mine_drone'], label: 'boss_s5_cryo_carrier ph2' },
        { bossId: 'boss_s5_cryo_carrier', practicePhase: 3, expectedIds: ['enemy_cryo_mine_drone'], label: 'boss_s5_cryo_carrier ph3' },
        {
          bossId: 'boss_s6_otakebi',
          practicePhase: 2,
          expectedIds: ['enemy_red_blimp', 'enemy_aegis_ace'],
          label: 'boss_s6_otakebi ph2',
        },
        { bossId: 'boss_s7_magma_behemoth', practicePhase: 2, expectedIds: ['enemy_slag_burrower'], label: 'boss_s7_magma_behemoth ph2' },
        { bossId: 'boss_s8_storm_kraken', practicePhase: 2, expectedIds: ['enemy_storm_skiff'], label: 'boss_s8_storm_kraken ph2' },
        { bossId: 'boss_s8_storm_kraken', practicePhase: 3, expectedIds: ['enemy_storm_skiff'], label: 'boss_s8_storm_kraken ph3' },
      ];

      for (const { bossId, practicePhase, expectedIds, killPartId, label } of bossPhases) {
        const expectedSet = new Set<EnemyId>(expectedIds);
        for (const mode of ['solo', 'coop'] as const) {
          for (const pilotXPx of [135, 191, 210]) {
            const world = createWorldState({
              mode,
              weapons: mode === 'coop' ? ['wpn_spread', 'wpn_flamer'] : ['wpn_spread', null],
              runSeed: 7,
              contentHash: CONTENT_HASH,
              sectorId: CONTENT_REGISTRY.sectorOrder[0]!,
              sectorIndex: 0,
              startWeaponLevel: 6,
              initialAutofire: [false, false],
              registry: CONTENT_REGISTRY,
              rules: { ...DEFAULT_WORLD_RULES, runKind: 'boss_practice', practicePhase, threatRank: 5 },
            });
            initSectorTimeline(world, CONTENT_REGISTRY.sectorOrder[0]!, 0, CONTENT_REGISTRY, 7);
            spawnBoss(world, bossId, CONTENT_REGISTRY);
            world.boss.entryRemainingTicks = 0;
            if (killPartId !== undefined) {
              const toKill = world.pools.enemies.find((e) => e.active && e.bossPartId === killPartId);
              expect(toKill, `part ${killPartId} present on ${label}`).toBeDefined();
              toKill!.hpSub = 0;
              toKill!.active = false;
            }

            const tightCounts = new Map<number, number>();
            const bodyCounts = new Map<number, number>();
            const adds: EnemySlot[] = [];
            let maxExpectedConcurrent = 0;
            for (let t = 0; t < 600; t++) {
              for (const p of world.players) {
                if (p.active) {
                  p.iFrames = 999;
                  p.x = pilotXPx * FX_SCALE;
                  p.y = 340 * FX_SCALE;
                }
              }
              stepWorld(world, 0, 0, CONTENT_REGISTRY);

              collectHulls(world.pools.enemies, adds);
              let expectedActive = 0;
              for (const e of adds) if (expectedSet.has(e.enemyId!)) expectedActive++;
              if (expectedActive > maxExpectedConcurrent) maxExpectedConcurrent = expectedActive;

              for (let i = 0; i < adds.length; i++) {
                const a = adds[i]!;
                for (let j = i + 1; j < adds.length; j++) {
                  const b = adds[j]!;
                  if (a.layer !== b.layer) continue;
                  const dist = hullDistancePx(a, b);
                  const dA = CONTENT_REGISTRY.enemies[a.enemyId!];
                  const dB = CONTENT_REGISTRY.enemies[b.enemyId!];
                  const rA = (dA.shotHitRadiusFx ?? dA.hitboxRadiusFx) / FX_SCALE;
                  const rB = (dB.shotHitRadiusFx ?? dB.hitboxRadiusFx) / FX_SCALE;
                  const thresh =
                    a.layer === 'air'
                      ? Math.min(26, Math.max(14, 0.65 * (rA + rB)))
                      : Math.min(22, Math.max(12, 0.6 * (rA + rB)));
                  const key = pairKey(a, b);
                  const sameTrack = a.path === b.path && a.splinePathKey === b.splinePathKey;
                  if (dist < 10) tightCounts.set(key, (tightCounts.get(key) ?? 0) + 1);
                  if (dist < thresh) bodyCounts.set(key, (bodyCounts.get(key) ?? 0) + 1);
                  const bN = bodyCounts.get(key) ?? 0;
                  const tN = tightCounts.get(key) ?? 0;
                  const limitB = sameTrack ? 20 : 40;
                  const limitT = sameTrack ? 10 : 22;
                  if (bN >= limitB || tN >= limitT) expect.fail(
                    `${label} (${mode}) px=${pilotXPx} t=${t}: ${a.enemyId}(${a.path}) + ${b.enemyId}(${b.path}) body=${bN}t tight=${tN}t`,
                  );
                }
              }
            }
            expect(
              maxExpectedConcurrent,
              `${label} (${mode}) px=${pilotXPx} observed >= 2 simultaneous adds from [${expectedIds.join(', ')}]`,
            ).toBeGreaterThanOrEqual(2);
          }
        }
      }
    },
  );
});
