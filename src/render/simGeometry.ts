// Pure Pixi-free simulation geometry helpers shared between `src/app/`, `src/render/renderer.ts` and `src/render/pipeline/`.
// Keeping these out of the renderer modules prevents Flight Deck startup from pulling PixiJS or bakery chunks.
import type { BossDef } from '@content/types';
import type { SimEvent } from '@sim/state/events';
import type { EnemyBulletSlot, EnemySlot } from '@sim/state/pools';
import type { WorldState } from '@sim/state/world';

const TWO_PI = Math.PI * 2;
const FX_SCALE = 1 / 256;

function fx(value: number): number {
  return value * FX_SCALE;
}

export interface V8EnemyPartRead {
  /** Boss part presence (`0=live`, `1=hidden`, `2=warning`, `3=submerged`). */
  readonly bossPresence?: number;
  /** Articulated joint/facing angle (`0..1023`). */
  readonly poseAngle1024?: number;
  /** Regular enemy submerged state (`0=surface`, `1=submerged`, `2=surfacing_telegraph`). */
  readonly submergedState?: number;
  /** Shield Relay projector UID shielding this unit (`-1` = none). */
  readonly shieldedByUid?: number;
}

export interface V8BossRuntimeRead {
  readonly formIndex?: number;
  readonly formCount?: number;
  readonly phaseTicks?: number;
  readonly duelState?: number;
  readonly bodyXFx?: readonly number[];
  readonly bodyYFx?: readonly number[];
  readonly bodyAng1024?: readonly number[];
  readonly trailXFx?: readonly number[];
  readonly trailYFx?: readonly number[];
  readonly trailHead?: number;
  readonly trailResidualFx?: number;
  readonly poseAngle1024?: readonly number[];
}

export interface CapsuleBeamGeometry {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly radiusPx: number;
}

/** Route sound and steam to the moving socket without editing the shared sim
 * event. A group with several live cores has no unique source. Cores come from the boss's content
 * definition, so `src/app/` never loads the sprite-heavy visual specs. */
export function locateArmorBreak(
  event: Readonly<SimEvent>,
  world: Readonly<WorldState>,
  def: Readonly<Pick<BossDef, 'parts'>> | null | undefined,
): SimEvent {
  if (!def || !world.boss.active) return event;
  let result: SimEvent | undefined;
  for (const core of def.parts) {
    if (core.role !== 'core' || core.armorGroup !== event.value) continue;
    const live = world.pools.enemies.find(e => e.active && e.hpSub > 0 && e.bossPartId === core.id);
    if (!live) continue;
    if (result) return event;
    result = { ...event, xFx: live.x, yFx: live.y };
  }
  return result ?? event;
}

/**
 * Determine boss hull presence (`0=live`, `1=hidden`, `2=warning`, `3=submerged`) from optional
 * v8 part presence fields without hiding live bosses that have no v8 presence tags.
 */
export function resolveBossHullPresence(
  _boss: Readonly<WorldState['boss']> & V8BossRuntimeRead,
  spec: { readonly cores: readonly { readonly corePartId: string }[] },
  parts: ReadonlyMap<string, Readonly<EnemySlot>>,
): number {
  let coreCount = 0;
  let coreHidden = 0;
  let coreSubmerged = 0;
  let coreWarning = 0;
  for (let c = 0; c < spec.cores.length; c++) {
    const slot = parts.get(spec.cores[c]!.corePartId) as (Readonly<EnemySlot> & V8EnemyPartRead) | undefined;
    if (!slot) continue;
    coreCount++;
    const p = slot.bossPresence ?? 0;
    if (p === 1) coreHidden++;
    else if (p === 3) coreSubmerged++;
    else if (p === 2) coreWarning++;
  }
  if (coreCount > 0) {
    if (coreHidden + coreSubmerged === coreCount) return coreSubmerged > 0 ? 3 : 1;
    if (coreWarning > 0 && coreHidden + coreSubmerged + coreWarning === coreCount) return 2;
    return 0;
  }
  if (parts.size > 0) {
    let hidden = 0;
    let submerged = 0;
    let warning = 0;
    for (const en of parts.values()) {
      const p = (en as Readonly<EnemySlot> & V8EnemyPartRead).bossPresence ?? 0;
      if (p === 1) hidden++;
      else if (p === 3) submerged++;
      else if (p === 2) warning++;
    }
    if (hidden + submerged === parts.size) return submerged > 0 ? 3 : 1;
    if (warning > 0 && hidden + submerged + warning === parts.size) return 2;
  }
  return 0;
}

/**
 * Pure headless helper computing oriented capsule-beam endpoints (logical px) from an
 * `EnemyBulletSlot` carrying `lengthFx > 0` or `isBeam === true`.
 */
export function computeCapsuleBeamEndpoints(
  b: Readonly<Pick<EnemyBulletSlot, 'x' | 'y' | 'vx' | 'vy' | 'angleAng' | 'lengthFx' | 'radiusFx'>>,
  alpha: number,
): CapsuleBeamGeometry {
  const ox = fx(b.x - b.vx * (1 - alpha));
  const oy = fx(b.y - b.vy * (1 - alpha));
  const rad = (b.angleAng / 1024) * TWO_PI;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const lengthPx = Math.max(8, fx(b.lengthFx));
  const radiusPx = Math.max(2, fx(b.radiusFx));
  return {
    x0: ox,
    y0: oy,
    x1: ox + dx * lengthPx,
    y1: oy + dy * lengthPx,
    radiusPx,
  };
}
