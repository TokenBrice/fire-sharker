/**
 * Threat Rank access through the hashed registry (`registry.threatRanks`), so `src/sim/**` never
 * value-imports the content table module. Rank is clamped to the authored `0..5` range.
 */
import type { ContentRegistry } from '@content/types';
import { clampInt } from '@sim/math/fixed';

export function threatRankDef(registry: Pick<ContentRegistry, 'threatRanks'>, rank: number): ContentRegistry['threatRanks'][number] {
  const ranks = registry.threatRanks;
  return ranks[clampInt(rank, 0, ranks.length - 1)] ?? ranks[0];
}
