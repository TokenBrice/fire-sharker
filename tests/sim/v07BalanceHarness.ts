import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_REGISTRY } from '@content/registry';
import { resolveSectorDef, type CampaignSectorId, type ContentRegistry, type WeaponId, type WeaponLevel } from '@content/types';
import { OVERHAUL_BOSS_BAND_MAX_BPS, OVERHAUL_BOSS_BAND_MIN_BPS } from '@content/weaponUpgrades';
import { fxFromInt } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, type EnemySlot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState } from '@sim/state/world';
import { WEAPON_BEHAVIORS, type WeaponBehaviorHandler } from '@sim/systems/weapons/index';
import { createTestRegistry } from './helpers/testRegistry';
import { createV07WorldInit, QUIET_SECTOR_1 } from './helpers/worldInit';

/* ------------------------------------------------------------------ */
/* Shared fixtures                                                     */
/* ------------------------------------------------------------------ */

export const ALL_6_PLANES: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];

/**
 * Live boss-encounter window (`[15, 70] s` at 60 Hz), measured like `campaignClear` / `classicCampaignLive`
 * telemetry: `SectorRunTelemetry.bossTicks` = boss spawn → sector clear, i.e. the 120 t entry + the engaged fight
 * (`BossRuntimeState.elapsedTicks`) + the 180 t clear grace (−1 t hand-off) + the v0.8 D6 world-frozen
 * hit-stop steps (`SectorRunTelemetry.bossHitStopTicks`) = `fightTicks + hitStopTicks + 299`.
 *
 * The v0.7 `[900, 4_200] t` band was authored before D6 hit-stop existed, so it gates live encounter ticks
 * (`bossTicks - hitStopTicks`, excluding world-frozen hit-stop frames); `LIVE_BOSS_WALL_MAX_TICKS` (`4_320 t` = 72 s)
 * keeps a separate wall-clock sanity cap on raw `bossTicks`.
 */
export const LIVE_BOSS_MIN_TICKS = 900;
export const LIVE_BOSS_MAX_TICKS = 4_200;
export const LIVE_BOSS_WALL_MAX_TICKS = 4_320;
export const LIVE_SEED = 0x4d_2026;

export const CORE_STAGES: readonly CampaignSectorId[] = CONTENT_REGISTRY.sectorOrder;
export const CLASSIC_BOSS_STAGES: readonly CampaignSectorId[] = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);

export function bossSegmentIndexOf(sectorId: CampaignSectorId): number {
  const idx = resolveSectorDef(CONTENT_REGISTRY, sectorId).segments.findIndex((seg) => seg.kind === 'boss');
  if (idx < 0) throw new Error(`${sectorId} has no boss segment`);
  return idx;
}

export function campaignIndexOf(sectorId: CampaignSectorId): number {
  const coreIdx = CORE_STAGES.indexOf(sectorId);
  return coreIdx >= 0 ? coreIdx : CLASSIC_SECTOR_ORDER.indexOf(sectorId as (typeof CLASSIC_SECTOR_ORDER)[number]);
}

const QUIET_REGISTRY: ContentRegistry = createTestRegistry({ sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 } });

const DPS_WARMUP_TICKS = 60;
const DPS_MEASURE_TICKS = 300;
export const DPS_LEVEL: WeaponLevel = 6;
const PLAYER_Y_PX = 346;
const BOSS_PART_RADIUS_PX = 20;
/** D-076 boss band per legal build, both condition states, both focus states. */
export const DPS_RATIO_MIN = OVERHAUL_BOSS_BAND_MIN_BPS / 10_000;
export const DPS_RATIO_MAX = OVERHAUL_BOSS_BAND_MAX_BPS / 10_000;
/** Forced Overhaul condition levels: 0 = floor (every condition unmet), 10_000 = peak (fully met). */
export const CONDITION_STATES = [
  ['floor', 0],
  ['peak', 10_000],
] as const;

/**
 * Runs `measure` with every boss hit of `weaponId` forced to Overhaul condition `conditionBps` (the handler's
 * `bossConditionBps` hook is swapped for the call and restored after it).
 */
function withForcedCondition<T>(weaponId: WeaponId, conditionBps: number, measure: () => T): T {
  const handler = WEAPON_BEHAVIORS[weaponId] as WeaponBehaviorHandler;
  const own = Object.prototype.hasOwnProperty.call(handler, 'bossConditionBps');
  const previous = handler.bossConditionBps;
  handler.bossConditionBps = () => conditionBps;
  try {
    return measure();
  } finally {
    if (own && previous !== undefined) handler.bossConditionBps = previous;
    else delete handler.bossConditionBps;
  }
}

/**
 * Realized boss-part damage (SubHp) over `DPS_MEASURE_TICKS` of held FIRE (plus FOCUS when `focused`) against a
 * pinned, armor-free boss turret, with every boss hit at Overhaul condition `conditionBps` (default: the peak).
 */
export function measureBossPartDamage(weaponId: WeaponId, mask: number, distPx: number, focused = false, conditionBps = 10_000, dxPx = 0, radiusPx = BOSS_PART_RADIUS_PX): number {
  return withForcedCondition(weaponId, conditionBps, () => measureBossPartDamageLive(weaponId, mask, distPx, focused, dxPx, radiusPx));
}

function measureBossPartDamageLive(weaponId: WeaponId, mask: number, distPx: number, focused: boolean, dxPx = 0, radiusPx = BOSS_PART_RADIUS_PX): number {
  const init = createV07WorldInit({ seed: 42, sectorId: 'sec_1_emerald_foothills', weapons: [weaponId, null], startWeaponLevel: DPS_LEVEL, registry: QUIET_REGISTRY });
  const world = createWorldState({ ...init, registry: QUIET_REGISTRY });
  world.timeline.takeoffTicksRemaining = 0;
  const p = world.players[0];
  p.upgradeMask = mask;
  const px = fxFromInt(135);
  const py = fxFromInt(PLAYER_Y_PX);
  p.x = px;
  p.y = py;
  const idx = allocEnemy(world);
  const part = world.pools.enemies[idx]! as EnemySlot;
  part.enemyId = 'enemy_scout_fighter';
  part.layer = 'air';
  part.path = 'straight';
  const ex = px + fxFromInt(dxPx);
  const ey = fxFromInt(PLAYER_Y_PX - distPx);
  part.x = ex;
  part.y = ey;
  part.spawnX = ex;
  part.spawnY = ey;
  part.vx = 0;
  part.vy = 0;
  part.hpSub = 2_000_000_000;
  part.maxHpSub = part.hpSub;
  part.radiusFx = fxFromInt(radiusPx);
  part.attackTimers.length = 0;
  part.bossPartId = 'boss_s1_colossus_turret_fl';
  part.shutterOpen = true;
  part.armorBps = 0;
  let measured = 0;
  for (let t = 0; t < DPS_WARMUP_TICKS + DPS_MEASURE_TICKS; t++) {
    const before = part.hpSub;
    stepWorld(world, focused ? INPUT_BIT.FIRE | INPUT_BIT.FOCUS : INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
    if (t >= DPS_WARMUP_TICKS) measured += before - part.hpSub;
    part.x = ex;
    part.y = ey;
    part.vx = 0;
    part.vy = 0;
    part.active = true;
    part.hpSub = 2_000_000_000;
    p.x = px;
    p.y = py;
  }
  return measured;
}
