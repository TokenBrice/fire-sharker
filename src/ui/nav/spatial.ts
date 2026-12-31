/**
 * Pure spatial focus resolution: in-zone cone search, linear fallback and zone links. No DOM, no React.
 */

export type NavDir = 'up' | 'down' | 'left' | 'right';

export interface NavRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SpatialCandidate<K = number> {
  readonly key: K;
  readonly rect: NavRect;
  readonly disabled?: boolean;
}

/** Cross-axis weight in the spatial score `primaryAxisDist + 2.5 * crossAxisDist`. */
export const CROSS_AXIS_WEIGHT = 2.5;
/** Half-angle of the search cone (±60°). */
export const CONE_HALF_ANGLE_DEG = 60;
const CONE_TAN = Math.tan((CONE_HALF_ANGLE_DEG * Math.PI) / 180);
const EPS = 0.5;

const centerOf = (r: NavRect): readonly [number, number] => [r.x + r.w / 2, r.y + r.h / 2];

/** Signed primary-axis distance and absolute cross-axis distance from `from` to `to` for `dir`. */
function axisDistances(from: NavRect, to: NavRect, dir: NavDir): readonly [number, number] {
  const [fx, fy] = centerOf(from);
  const [tx, ty] = centerOf(to);
  switch (dir) {
    case 'right':
      return [tx - fx, Math.abs(ty - fy)];
    case 'left':
      return [fx - tx, Math.abs(ty - fy)];
    case 'down':
      return [ty - fy, Math.abs(tx - fx)];
    case 'up':
      return [fy - ty, Math.abs(tx - fx)];
  }
}

/**
 * Pick the best candidate in `dir` from `currentRect`.
 * - Only enabled candidates whose centre is ahead within a ±60° cone qualify; score = primary + 2.5·cross.
 * - With `wrap`, if nothing qualifies, wrap to the candidate furthest *behind* (opposite edge), preferring the
 *   same row/column (score = distance from the far edge + 2.5·cross). Candidates not behind never wrap-match,
 *   so e.g. pressing right in a single vertical column stays put.
 * - The candidate whose centre coincides with `currentRect` is treated as self and skipped.
 * Returns the winning candidate's key, or `null`.
 */
export function resolveSpatialNext<K>(
  currentRect: NavRect,
  candidates: readonly SpatialCandidate<K>[],
  dir: NavDir,
  wrap: boolean,
): K | null {
  let best: K | null = null;
  let bestScore = Infinity;
  const behind: { key: K; primary: number; cross: number }[] = [];

  for (const c of candidates) {
    if (c.disabled) continue;
    const [primary, cross] = axisDistances(currentRect, c.rect, dir);
    if (Math.abs(primary) < EPS && cross < EPS) continue; // self
    if (primary > EPS) {
      if (cross > primary * CONE_TAN + EPS) continue; // outside ±60° cone
      const score = primary + CROSS_AXIS_WEIGHT * cross;
      if (score < bestScore) {
        bestScore = score;
        best = c.key;
      }
    } else if (primary < -EPS) {
      behind.push({ key: c.key, primary, cross });
    }
  }
  if (best !== null || !wrap || behind.length === 0) return best;

  // Wrap: the far edge is the most negative primary (furthest behind).
  let farEdge = 0;
  for (const b of behind) farEdge = Math.min(farEdge, b.primary);
  for (const b of behind) {
    const score = b.primary - farEdge + CROSS_AXIS_WEIGHT * b.cross;
    if (score < bestScore) {
      bestScore = score;
      best = b.key;
    }
  }
  return best;
}

/** Linear fallback (no layout known): left/up = previous, right/down = next, skipping disabled. */
export function resolveLinearNext(
  index: number,
  count: number,
  dir: NavDir,
  wrap: boolean,
  isDisabled: (i: number) => boolean = () => false,
): number | null {
  if (count <= 0) return null;
  const step = dir === 'left' || dir === 'up' ? -1 : 1;
  let i = index;
  for (let n = 0; n < count; n++) {
    i += step;
    if (i < 0 || i >= count) {
      if (!wrap) return null;
      i = (i + count) % count;
    }
    if (i === index) return null;
    if (!isDisabled(i)) return i;
  }
  return null;
}

/** Nearest enabled index to `from`, searching backward first, then forward. */
export function nearestEnabledIndex(from: number, itemCount: number, isDisabled: (i: number) => boolean): number | null {
  const start = Math.min(from, itemCount - 1);
  for (let i = start; i >= 0; i--) if (!isDisabled(i)) return i;
  for (let i = Math.max(0, start + 1); i < itemCount; i++) if (!isDisabled(i)) return i;
  return null;
}

export type ZoneLinks = Readonly<Record<string, Partial<Record<NavDir, string>>>>;

export interface ZonedCandidate<K> extends SpatialCandidate<K> {
  readonly zone: string;
}

export interface ZonedNavInput<K> {
  readonly current: K;
  readonly currentRect: NavRect;
  readonly currentZone: string;
  /** Every other navigable item (the current one is ignored if present). */
  readonly candidates: readonly ZonedCandidate<K>[];
  readonly dir: NavDir;
  readonly zoneLinks?: ZoneLinks | undefined;
  /** Last-focused item per zone (restored when re-entering a zone). */
  readonly lastByZone?: ReadonlyMap<string, K> | undefined;
  /** Wrap inside the current zone in every direction (default false). */
  readonly wrap?: boolean | undefined;
}

export interface ZonedNavResult<K> {
  readonly next: K | null;
  /** Target zone when the move followed a `zoneLinks` edge. */
  readonly crossedZone: string | null;
  /** True when no in-zone move and no link exist: the cursor stays put (soft error bump). */
  readonly blocked: boolean;
}

const MAX_ZONE_HOPS = 8;

function nearestCandidate<K>(from: NavRect, cands: readonly SpatialCandidate<K>[]): K | null {
  const [fx, fy] = centerOf(from);
  let best: K | null = null;
  let bestD = Infinity;
  for (const c of cands) {
    if (c.disabled) continue;
    const [cx2, cy2] = centerOf(c.rect);
    const d = (cx2 - fx) * (cx2 - fx) + (cy2 - fy) * (cy2 - fy);
    if (d < bestD) {
      bestD = d;
      best = c.key;
    }
  }
  return best;
}

/**
 * Zone-scoped spatial move: search the current zone first (no wrap unless `wrap`), then follow
 * `zoneLinks[zone][dir]` (skipping empty zones, max 8 hops) to the target zone's remembered item, else the
 * best spatial match there, else its nearest item. No link → `blocked` (never a global teleport).
 */
export function resolveZonedNext<K>(i: ZonedNavInput<K>): ZonedNavResult<K> {
  const same = i.candidates.filter((c) => c.zone === i.currentZone && c.key !== i.current);
  const inZone = resolveSpatialNext(i.currentRect, same, i.dir, i.wrap === true);
  if (inZone !== null) return { next: inZone, crossedZone: null, blocked: false };

  let zone = i.currentZone;
  const visited = new Set<string>([zone]);
  for (let hop = 0; hop < MAX_ZONE_HOPS; hop++) {
    const target = i.zoneLinks?.[zone]?.[i.dir];
    if (target === undefined || visited.has(target)) break;
    visited.add(target);
    const inTarget = i.candidates.filter((c) => c.zone === target && c.key !== i.current && !c.disabled);
    if (inTarget.length > 0) {
      const remembered = i.lastByZone?.get(target);
      if (remembered !== undefined && inTarget.some((c) => c.key === remembered)) {
        return { next: remembered, crossedZone: target, blocked: false };
      }
      const pick = resolveSpatialNext(i.currentRect, inTarget, i.dir, false) ?? nearestCandidate(i.currentRect, inTarget);
      return { next: pick, crossedZone: target, blocked: pick === null };
    }
    zone = target;
  }
  return { next: null, crossedZone: null, blocked: true };
}
