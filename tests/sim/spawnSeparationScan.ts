/**
 * Spawn separation invariants across all 20 campaign stages (Core S1–S10, Classic C1–C10)
 * and boss `spawnFromPart` multi-add catapult launches (`docs/archive/plans/spawn-separation-and-visual-audit.md`).
 *
 * Prevents same-layer enemies from spawning or flying visually fused on top of each other:
 *  - Air layer overlap threshold: `min(26, max(14, 0.65 * (shotHitR_A + shotHitR_B)))` px.
 *  - Ground/Sea overlap threshold: `min(22, max(12, 0.60 * (shotHitR_A + shotHitR_B)))` px.
 *  - Same-path / co-moving pair (`path + splinePathKey` identical): 0 pairs with `dist < thresh` for >= 20t
 *    or `dist < 10 px` for >= 10t while both are on-screen (`x in [0, 270]`, `y in [0, 360]`).
 *  - Cross-path pair: 0 pairs with `dist < thresh` for >= 40t or `dist < 10 px` for >= 22t while on-screen.
 *  - Coupled articulated convoys (`enemy_ignis_drill_*` with each other; `enemy_ironwake_*` with each other)
 *    are exempt as single multi-segment entities.
 *  - Boss `spawnFromPart` launches with `count >= 2` space siblings symmetrically by
 *    `min(28 px, max(16 px, 2 * hullR + 4 px))` (capped to fit the playfield width), never collapse near
 *    playfield edges, and keep live `dive` / `strafe_h` siblings separated through sustained flight.
 */
import { expect, it } from 'vitest';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { SectorId, CampaignSectorId, EnemyId } from '@content/types';
import { FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { hash32 } from '@sim/math/rng';
import { createWorldState, DEFAULT_WORLD_RULES } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import type { EnemySlot } from '@sim/state/pools';
import { initSectorTimeline } from '@sim/systems/timeline';

const ARTICULATED_DRILL = new Set<EnemyId>(['enemy_ignis_drill_head', 'enemy_ignis_drill_seg']);
const ARTICULATED_TRAIN = new Set<EnemyId>(['enemy_ironwake_loco', 'enemy_ironwake_coupler', 'enemy_ironwake_armor']);

function isArticulatedPair(a: EnemyId, b: EnemyId): boolean {
  return (ARTICULATED_DRILL.has(a) && ARTICULATED_DRILL.has(b)) || (ARTICULATED_TRAIN.has(a) && ARTICULATED_TRAIN.has(b));
}

export function collectHulls(enemies: readonly EnemySlot[], active: EnemySlot[]): void {
  let count = 0;
  for (const e of enemies) {
    if (e.active && e.enemyId !== null && e.bossPartId === null && e.parentEnemyUid <= 0 &&
        e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX) {
      active[count++] = e;
    }
  }
  active.length = count;
}

// UIDs are positive and monotone. Pack two 26-bit UIDs without 32-bit truncation.
export function pairKey(a: EnemySlot, b: EnemySlot): number {
  const stride = 2 ** 26;
  if (a.uid >= stride || b.uid >= stride) throw new Error('Spawn scan exceeded its UID range');
  return a.uid * stride + b.uid;
}

export function hullDistancePx(a: EnemySlot, b: EnemySlot): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  // Even the largest body threshold is 26 px. Preserve hypot rounding for close pairs.
  if (dx * dx + dy * dy > (26 * FX_SCALE) ** 2) return Infinity;
  return Math.hypot(dx / FX_SCALE, dy / FX_SCALE);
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

export function scanStageOverlaps(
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
        sectorId,
        sectorIndex,
        startWeaponLevel: 1,
        initialAutofire: [false, false],
        registry: CONTENT_REGISTRY,
        rules: { ...DEFAULT_WORLD_RULES, threatRank: 5 },
      });
      initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, 0);

      const tightCounts = new Map<number, number>();
      const bodyCounts = new Map<number, number>();
      const active: EnemySlot[] = [];
      const meta = new Map<
        number,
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

        collectHulls(world.pools.enemies, active);

        for (let i = 0; i < active.length; i++) {
          const a = active[i]!;
          if (a.enemyId === null) continue;
          const aId = a.enemyId;
          for (let j = i + 1; j < active.length; j++) {
            const b = active[j]!;
            if (b.enemyId === null) continue;
            const bId = b.enemyId;
            if (a.layer !== b.layer) continue;
            if (isArticulatedPair(aId, bId)) continue;

            const dist = hullDistancePx(a, b);
            if (dist === Infinity) continue;
            const defA = CONTENT_REGISTRY.enemies[aId];
            const defB = CONTENT_REGISTRY.enemies[bId];
            const rA = (defA.shotHitRadiusFx ?? defA.hitboxRadiusFx) / FX_SCALE;
            const rB = (defB.shotHitRadiusFx ?? defB.hitboxRadiusFx) / FX_SCALE;
            const thresh =
              a.layer === 'air'
                ? Math.min(26, Math.max(14, 0.65 * (rA + rB)))
                : Math.min(22, Math.max(12, 0.6 * (rA + rB)));

            const key = pairKey(a, b);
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
                  aId,
                  bId,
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

export function checkCoreStages(sectors: readonly SectorId[]): void {
  it.each(sectors)(
    'Core %s has zero stacked enemy spawns (all elastic variants, solo + co-op, Threat 5)',
    { timeout: 120_000 },
    (sectorId) => {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const seeds = seedsCoveringAllElasticVariants(sectorId, sectorIndex);
      const violations = scanStageOverlaps(sectorId, CONTENT_REGISTRY.sectorOrder, [
        ['solo', seeds],
        ['coop', seeds],
      ]);
      expect(violations, JSON.stringify(violations, null, 2)).toEqual([]);
    },
  );
}
