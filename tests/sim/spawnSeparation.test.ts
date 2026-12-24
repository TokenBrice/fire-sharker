/**
 * Spawn separation invariants across all 20 campaign stages (Core S1–S10, Classic C1–C10)
 * and boss `spawnFromPart` multi-add catapult launches (`docs/plans/spawn-separation-and-visual-audit.md`).
 *
 * Prevents same-layer enemies from spawning or flying visually fused on top of each other:
 *  - Air layer overlap threshold: `min(26, max(14, 0.65 * (shotHitR_A + shotHitR_B)))` px.
 *  - Ground/Sea overlap threshold: `min(22, max(12, 0.60 * (shotHitR_A + shotHitR_B)))` px.
 *  - Same-path / co-moving pair (`path + splinePathKey` identical): 0 pairs with `dist < thresh` for >= 20t
 *    or `dist < 10 px` for >= 10t while both are on-screen (`x in [0, 270]`, `y in [0, 360]`).
 *  - Cross-path pair: 0 pairs with `dist < thresh` for >= 40t or `dist < 10 px` for >= 22t while on-screen.
 *  - Coupled articulated convoys (`enemy_ignis_drill_*` with each other; `enemy_ironwake_*` with each other)
 *    are exempt as single multi-segment entities.
 *  - Boss `spawnFromPart` launches with `count >= 2` space siblings symmetrically by at least
 *    `max(16 px, 2 * visHalfW + 4 px)` and never collapse onto the same X near playfield edges.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { BossId, CampaignSectorId, EnemyId } from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { hash32 } from '@sim/math/rng';
import { createWorldState, DEFAULT_WORLD_RULES } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { spawnBoss, stepBossAI } from '@sim/systems/boss';
import { initSectorTimeline } from '@sim/systems/timeline';

const ARTICULATED_DRILL = new Set<EnemyId>(['enemy_ignis_drill_head', 'enemy_ignis_drill_seg']);
const ARTICULATED_TRAIN = new Set<EnemyId>(['enemy_ironwake_loco', 'enemy_ironwake_coupler', 'enemy_ironwake_armor']);

function isArticulatedPair(a: EnemyId, b: EnemyId): boolean {
  return (ARTICULATED_DRILL.has(a) && ARTICULATED_DRILL.has(b)) || (ARTICULATED_TRAIN.has(a) && ARTICULATED_TRAIN.has(b));
}

interface OverlapViolation {
  readonly seg: number;
  readonly tick: number;
  readonly scrollPx: number;
  readonly variant: number;
  readonly layer: string;
  readonly sameTrack: boolean;
  readonly bodyTicks: number;
  readonly tightTicks: number;
  readonly minDistPx: number;
  readonly threshPx: number;
  readonly xPx: number;
  readonly yPx: number;
  readonly pair: string;
  readonly coop: boolean;
}

function scanStageOverlaps(
  sectorId: CampaignSectorId,
  order: readonly CampaignSectorId[],
  runs: ReadonlyArray<readonly ['solo' | 'coop', readonly number[]]>,
): OverlapViolation[] {
  const found = new Map<string, OverlapViolation>();
  const sectorIndex = order.indexOf(sectorId);

  for (const [mode, seeds] of runs) {
    for (const seed of seeds) {
      const world = createWorldState({
        mode,
        weapons: mode === 'coop' ? ['wpn_spread', 'wpn_flamer'] : ['wpn_spread', null],
        runSeed: seed,
        contentHash: CONTENT_HASH,
        startWeaponLevel: 1,
        initialAutofire: [false, false],
        registry: CONTENT_REGISTRY,
        rules: { ...DEFAULT_WORLD_RULES, threatRank: 5 },
      });
      initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, 0);

      const tightCounts = new Map<string, number>();
      const bodyCounts = new Map<string, number>();
      const meta = new Map<
        string,
        {
          seg: number;
          tick: number;
          scrollPx: number;
          variant: number;
          aId: EnemyId;
          bId: EnemyId;
          layer: string;
          pA: string;
          pB: string;
          minDistPx: number;
          threshPx: number;
          xPx: number;
          yPx: number;
          coop: boolean;
        }
      >();

      for (let step = 0; step < 12_000; step++) {
        for (const p of world.players) {
          if (p.active) {
            p.iFrames = 999;
            p.x = 135 * FX_SCALE;
            p.y = 340 * FX_SCALE;
          }
        }
        if (world.phase !== 'Playing' || world.timeline.sectorId !== sectorId || world.timeline.isBossSegment) break;
        stepWorld(world, 0, 0, CONTENT_REGISTRY);

        const active = world.pools.enemies.filter(
          (e) =>
            e.active &&
            e.bossPartId === null &&
            e.parentEnemyUid <= 0 &&
            e.x >= 0 &&
            e.x <= PLAYFIELD_W_FX &&
            e.y >= 0 &&
            e.y <= PLAYFIELD_H_FX,
        );

        for (let i = 0; i < active.length; i++) {
          const a = active[i]!;
          for (let j = i + 1; j < active.length; j++) {
            const b = active[j]!;
            if (a.layer !== b.layer) continue;
            if (isArticulatedPair(a.enemyId, b.enemyId)) continue;

            const dx = (a.x - b.x) / FX_SCALE;
            const dy = (a.y - b.y) / FX_SCALE;
            const dist = Math.hypot(dx, dy);
            const defA = CONTENT_REGISTRY.enemies[a.enemyId];
            const defB = CONTENT_REGISTRY.enemies[b.enemyId];
            const rA = (defA.shotHitRadiusFx ?? defA.hitboxRadiusFx) / FX_SCALE;
            const rB = (defB.shotHitRadiusFx ?? defB.hitboxRadiusFx) / FX_SCALE;
            const thresh =
              a.layer === 'air'
                ? Math.min(26, Math.max(14, 0.65 * (rA + rB)))
                : Math.min(22, Math.max(12, 0.6 * (rA + rB)));

            const key = `${a.uid}:${b.uid}`;
            if (dist < 10) tightCounts.set(key, (tightCounts.get(key) ?? 0) + 1);
            if (dist < thresh) {
              bodyCounts.set(key, (bodyCounts.get(key) ?? 0) + 1);
              const cur = meta.get(key);
              if (cur === undefined || dist < cur.minDistPx) {
                meta.set(key, {
                  seg: world.timeline.segmentIndex,
                  tick: cur?.tick ?? world.timeline.segmentTick,
                  scrollPx: cur?.scrollPx ?? Math.round(world.timeline.segmentScrollPxFx / FX_SCALE),
                  variant: world.timeline.elasticVariantIndex,
                  aId: a.enemyId,
                  bId: b.enemyId,
                  layer: a.layer,
                  pA: a.path + (a.splinePathKey ? `:${a.splinePathKey}` : ''),
                  pB: b.path + (b.splinePathKey ? `:${b.splinePathKey}` : ''),
                  minDistPx: dist,
                  threshPx: thresh,
                  xPx: Math.round(a.x / FX_SCALE),
                  yPx: Math.round(a.y / FX_SCALE),
                  coop: a.coopOnly || b.coopOnly,
                });
              }
            }
          }
        }
      }

      for (const [key, m] of meta.entries()) {
        const tightTicks = tightCounts.get(key) ?? 0;
        const bodyTicks = bodyCounts.get(key) ?? 0;
        const sameTrack = m.pA === m.pB;
        const violates = sameTrack ? bodyTicks >= 20 || tightTicks >= 10 : bodyTicks >= 40 || tightTicks >= 22;
        if (!violates) continue;

        const pair = [`${m.aId}(${m.pA})`, `${m.bId}(${m.pB})`].sort().join(' + ');
        const sig = `${m.seg}|${m.layer}|${m.variant}|${pair}`;
        const prev = found.get(sig);
        if (prev === undefined || bodyTicks > prev.bodyTicks) {
          found.set(sig, {
            seg: m.seg,
            tick: m.tick,
            scrollPx: m.scrollPx,
            variant: m.variant,
            layer: m.layer,
            sameTrack,
            bodyTicks,
            tightTicks,
            minDistPx: Number(m.minDistPx.toFixed(1)),
            threshPx: Number(m.threshPx.toFixed(1)),
            xPx: m.xPx,
            yPx: m.yPx,
            pair,
            coop: m.coop,
          });
        }
      }
    }
  }

  return [...found.values()].sort((a, b) => b.bodyTicks - a.bodyTicks);
}

/**
 * Computes a minimal deterministic set of run seeds (always including seed 7) that visits
 * every elastic sub-wave variant in `sectorId` at least once.
 */
function seedsCoveringAllElasticVariants(sectorId: CampaignSectorId, sectorIndex: number): number[] {
  const sec = CONTENT_REGISTRY.sectors[sectorId as keyof typeof CONTENT_REGISTRY.sectors];
  if (sec === undefined) return [7];
  const uncovered = new Set<string>();
  const subWaves: Array<{ segIdx: number; swIdx: number; weights: number[]; total: number }> = [];

  for (let segIdx = 0; segIdx < sec.segments.length; segIdx++) {
    const seg = sec.segments[segIdx]!;
    if (seg.kind !== 'elastic_transit') continue;
    const allSw = [...seg.fillerSubWaves, seg.finalSubWave];
    for (let swIdx = 0; swIdx < allSw.length; swIdx++) {
      const sw = allSw[swIdx]!;
      const weights = sw.variants.map((v) => v.weight);
      const total = weights.reduce((a, b) => a + b, 0);
      subWaves.push({ segIdx, swIdx, weights, total });
      for (let vi = 0; vi < sw.variants.length; vi++) uncovered.add(`${segIdx}:${swIdx}:${vi}`);
    }
  }

  const pickIdx = (seed: number, sw: { segIdx: number; swIdx: number; weights: number[]; total: number }): number => {
    if (sw.total <= 0) return 0;
    const roll = hash32(seed, sectorIndex, sw.segIdx, sw.swIdx) % sw.total;
    let acc = 0;
    for (let i = 0; i < sw.weights.length; i++) {
      acc += sw.weights[i]!;
      if (roll < acc) return i;
    }
    return sw.weights.length - 1;
  };

  const seeds: number[] = [];
  const trySeed = (seed: number): boolean => {
    let coveredAny = false;
    for (const sw of subWaves) {
      const key = `${sw.segIdx}:${sw.swIdx}:${pickIdx(seed, sw)}`;
      if (uncovered.delete(key)) coveredAny = true;
    }
    return coveredAny;
  };

  trySeed(7);
  seeds.push(7);
  for (let s = 1; s <= 64 && uncovered.size > 0; s++) {
    if (s === 7) continue;
    if (trySeed(s)) seeds.push(s);
  }
  return seeds;
}

describe('Spawn separation invariants', () => {
  it.each(CONTENT_REGISTRY.sectorOrder)(
    'Core %s has zero stacked enemy spawns (all elastic variants + co-op, Threat 5)',
    (sectorId) => {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const soloSeeds = seedsCoveringAllElasticVariants(sectorId, sectorIndex);
      const violations = scanStageOverlaps(sectorId, CONTENT_REGISTRY.sectorOrder, [
        ['solo', soloSeeds],
        ['coop', [7]],
      ]);
      expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    },
  );

  it.each(CONTENT_REGISTRY.classicSectorOrder)(
    'Classic %s has zero stacked enemy spawns (solo + co-op, Threat 5)',
    (sectorId) => {
      const violations = scanStageOverlaps(sectorId, CONTENT_REGISTRY.classicSectorOrder, [
        ['solo', [7]],
        ['coop', [7]],
      ]);
      expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    },
  );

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
      const expectedStepFx = Math.max(4_096, (def.visHalfWFx ?? def.hitboxRadiusFx) * 2 + 1_024);

      for (const anchorXFx of [marginFx, Math.trunc(PLAYFIELD_W_FX / 2), PLAYFIELD_W_FX - marginFx]) {
        const world = createWorldState({
          mode: 'solo',
          weapons: ['wpn_spread', null],
          runSeed: 7,
          contentHash: CONTENT_HASH,
          startWeaponLevel: 6,
          initialAutofire: [false, false],
          registry: CONTENT_REGISTRY,
          rules: { ...DEFAULT_WORLD_RULES, runKind: 'boss_practice', practicePhase: c.phaseIndex + 1, threatRank: 0 },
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
});
