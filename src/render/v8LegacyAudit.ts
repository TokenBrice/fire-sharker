// Fire Sharker v0.8 (task a1) — dev-only legacy sprite lookup audit helper.
//
// Counts atlas lookups on gameplay layers L1–L6 that resolve to unaliased procedural legacy sprite
// IDs on the v0.8 art path. Tracking is disabled by default (`null` map in `HybridPixiSpriteAtlas`),
// imposing zero allocation and a single null-check when off.

export interface LegacyLookupRecord {
  readonly count: number;
  readonly layer: string;
}

export const LEGACY_AUDIT_LAYERS: ReadonlySet<string> = new Set([
  'L1_GroundFX',
  'L2_GroundUnits',
  'L3_AirUnits',
  'L4_PlayerFire',
  'L5_ExplosionsPickups',
  'L6_EnemyBullets',
]);

/** True for sprites authored in v0.8 packs or the v0.8 1× FX bakery (never legacy procedural art). */
export function isV8NativeSpriteId(id: string, packSpriteIds?: ReadonlySet<string> | null): boolean {
  if (packSpriteIds !== undefined && packSpriteIds !== null && packSpriteIds.has(id)) return true;
  return (
    id.startsWith('v8_') ||
    id.startsWith('v8s_') ||
    id.startsWith('v8l_') ||
    id.startsWith('v8b_') ||
    id.startsWith('v8u_') ||
    id.startsWith('v8p_') ||
    id.startsWith('v7_')
  );
}

/** Check URL query for opt-in `?v8audit=1` (pure helper; safe in headless tests without `location`). */
export function isV8AuditQueryEnabled(search?: string): boolean {
  const s = search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!s) return false;
  return new URLSearchParams(s).get('v8audit') === '1';
}
