/**
 * Core V2 Wave 0 — Stage & enemy mechanics (D-083): the seven reusable primitives of `stageMechanics.ts`,
 *   (1) Breach / Submerged enemy cycle, (2) Linked Fence, (3) Shield Relay, (4) Directional Armor / Reflector stance,
 *   (5) Returning / Split-on-Death ordnance, (6) Stage Vector / Vortex fields, (7) Acquisition cones, destructible
 *   `onDeathTrigger` props and the lethal S10 Reactor Trench,
 * plus stage blast doors and the replay determinism of a hazard schedule. Every fixture lives in a test-only
 * registry; the shipped S1–S10 stages stay byte-identical.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { BGM_BOSS_SECTOR } from '@content/types';
import type {
  ContentRegistry,
  EnemyAttackDef,
  EnemyDef,
  EnemyId,
  FixedSetPieceSegmentDef,
  SectorDef,
  StageHazardEventDef,
  TrenchDef,
} from '@content/types';
import {
  BPS_ONE,
  BOSS_RESERVED_SLOTS,
  INPUT_BIT,
  MAX_STAGE_WIND_FORCE_FX,
  MAX_VORTEX_FORCE_FX,
  PLAYER_MIN_Y_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  REFLECTOR_MIN_RANGE_FX,
  SHIELD_RELAY_DR_MAX_BPS,
  SHIELD_RELAY_DR_MIN_BPS,
  SHIELD_RELAY_MAX_ALLIES,
  SOLID_WALL_CORRIDOR_FX,
  SPLIT_CHAIN_RADIUS_FX,
  VORTEX_MEDAL_MULT,
} from '@sim/constants';
import { divTrunc, fxAtan2, fxHypot } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import {
  enemyIntangible,
  enemyJammedAt,
  type EnemySlot,
} from '@sim/state/pools';
import { computeStateHash, type WorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { spawnBoss } from '@sim/systems/boss';
import { getLiveOverhaulContext, stepPlayerDamageAndKills } from '@sim/systems/combat';
import { spawnPickup } from '@sim/systems/economy';
import { spawnEnemyAttack } from '@sim/systems/enemies';
import {
  enemyIncomingDamageBps,
  reflectorAnswers,
  searchlightSweepAng,
  spawnSolidWall,
  triggerStageOnDeath,
  WALL_SPAWN_TELEGRAPH_TICKS,
} from '@sim/systems/stageMechanics';
import { spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init } from './bots/campaignBots';
import { createTestRegistry } from './helpers/testRegistry';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const SECTOR_ID = 'sec_1_emerald_foothills';

function segment(events: readonly StageHazardEventDef[] = [], extra: Partial<FixedSetPieceSegmentDef> = {}): FixedSetPieceSegmentDef {
  return { kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [], ...extra, hazardEvents: events };
}

function sector(segments: readonly FixedSetPieceSegmentDef[]): SectorDef {
  return {
    id: SECTOR_ID,
    index: 0,
    actIndex: 1,
    trackId: 'bgm_sector1',
    bossTrackId: BGM_BOSS_SECTOR,
    techTier: 1,
    bossId: null,
    clearNoHitBonusScore: 0,
    clearXpReward: 0,
    segments,
  } as unknown as SectorDef;
}

function enemy(id: string, extra: Partial<EnemyDef> = {}): EnemyDef {
  return {
    id: id as EnemyId,
    layer: 'air',
    maxHpSub: 20_000,
    armorBps: 0,
    hitboxRadiusFx: 2_048,
    moveSpeedFx: 0,
    contactDamageSub: 200,
    bonusScore: 0,
    capacitorValue: 0,
    score: 10,
    explosionSize: 'small',
    tags: [],
    attacks: [],
    ...extra,
  } as EnemyDef;
}

function atk(extra: Partial<EnemyAttackDef> = {}): EnemyAttackDef {
  return {
    pattern: 'aimed',
    cooldownTicks: 120,
    firstShotDelayTicks: 60,
    rangeFx: 92_160,
    bulletShape: 'orb',
    bulletDamageSub: 100,
    bulletSpeedFx: 384,
    bulletCount: 1,
    spreadAng: 0,
    bulletRadiusFx: 384,
    grazeEligible: true,
    ...extra,
  };
}

const FENCE_ATTACK: EnemyAttackDef = atk({
  pattern: 'beam',
  isBeam: true,
  bindToSource: true,
  linkFence: true,
  durationTicks: 600,
  telegraphTicks: 6,
  firstShotDelayTicks: 4,
  cooldownTicks: 600,
  beamLengthFx: 8_192,
  bulletRadiusFx: 256,
});

function registryWith(defs: readonly EnemyDef[], sec: SectorDef): ContentRegistry {
  const enemies: Record<string, EnemyDef> = { ...CONTENT_REGISTRY.enemies };
  for (const def of defs) enemies[def.id] = def;
  return createTestRegistry({ enemies: enemies as unknown as ContentRegistry['enemies'], sectors: { ...CONTENT_REGISTRY.sectors, [SECTOR_ID]: sec } });
}

function makeWorld(registry: ContentRegistry, rules: { readonly threatRank?: number } = {}): WorldState {
  const init = createV07WorldInit({
    seed: 1,
    sectorId: SECTOR_ID,
    registry,
    weapons: ['wpn_spread', null],
    ...(rules.threatRank === undefined ? {} : { rules: { threatRank: rules.threatRank } }),
  });
  return createWorldFromV07Init(init, registry);
}

function tick(world: WorldState, registry: ContentRegistry, ticks: number, input = 0): void {
  for (let i = 0; i < ticks; i++) stepWorld(world, input, 0, registry);
}

function tickUntil(world: WorldState, registry: ContentRegistry, done: () => boolean, maxTicks: number): number {
  let ticks = 0;
  while (!done() && ticks < maxTicks) {
    tick(world, registry, 1);
    ticks += 1;
  }
  return ticks;
}

/** Spawns a fully arrived unit at an exact position through the canonical timeline spawner. */
function spawnUnit(world: WorldState, registry: ContentRegistry, enemyId: EnemyId, xFx: number, yFx: number): EnemySlot {
  const pool = world.pools.enemies;
  const before = new Set<number>();
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) if ((pool[i] as EnemySlot).active) before.add(i);
  spawnEnemyFromEvent(
    world,
    {
      atTick: 0,
      enemyId,
      count: 1,
      spacingTicks: 0,
      xFracBps: 5_000,
      xStepBps: 0,
      entryOffsetFx: 0,
      hpScaleBps: 10_000,
      path: registry.enemies[enemyId].layer === 'ground' ? 'scroll_ground' : 'straight',
    },
    0,
    registry,
  );
  for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) {
    const slot = pool[i] as EnemySlot;
    if (!slot.active || before.has(i) || slot.enemyId !== enemyId) continue;
    slot.x = xFx;
    slot.y = yFx;
    slot.spawnX = xFx;
    slot.spawnY = yFx;
    slot.vx = 0;
    slot.vy = 0;
    return slot;
  }
  throw new Error(`spawnUnit: ${enemyId} was not spawned`);
}

function activeBullets(world: WorldState): BulletSlot[] {
  return world.pools.enemyBullets.filter((b) => b.active);
}

function hazardsOfKind(world: WorldState, kind: string) {
  return world.pools.hazards.filter((h) => h.active && h.kind === kind);
}

function pilotOf(world: WorldState) {
  return world.players[0];
}

function placePilot(world: WorldState, xFx: number, yFx: number): void {
  const p = pilotOf(world);
  p.x = xFx;
  p.y = yFx;
  p.prevX = xFx;
  p.prevY = yFx;
}

type ShotSlot = WorldState['pools']['playerShots'][number];
type BulletSlot = WorldState['pools']['enemyBullets'][number];

/** Fires one stationary player shot at (`xFx`, `yFx`) and resolves it against units and ordnance. */
function fireShotAt(
  world: WorldState,
  registry: ContentRegistry,
  xFx: number,
  yFx: number,
  damageSub: number,
  opts: { readonly ordnanceBreaker?: boolean; readonly radiusFx?: number } = {},
): void {
  const index = world.pools.playerShots.findIndex((s) => !s.active);
  expect(index).toBeGreaterThanOrEqual(0);
  const shot = world.pools.playerShots[index] as ShotSlot;
  shot.active = true;
  shot.pilot = 0;
  shot.weaponId = pilotOf(world).weaponId;
  shot.x = xFx;
  shot.y = yFx;
  shot.prevX = xFx;
  shot.prevY = yFx;
  shot.originX = xFx;
  shot.originY = yFx;
  shot.vx = 0;
  shot.vy = 0;
  shot.radiusFx = opts.radiusFx ?? 256;
  shot.damageSub = damageSub;
  shot.pierceRemaining = 0;
  shot.maxAgeTicks = 2;
  shot.rangeFx = 65_536;
  shot.spawnedTick = world.tick;
  shot.ordnanceBreaker = opts.ordnanceBreaker === true;
  stepPlayerDamageAndKills(world, registry, getLiveOverhaulContext(world, registry));
}

/** Compresses a per-tick state sequence into runs of `(state, length)`. */
function runs<T>(values: readonly T[]): { readonly value: T; readonly length: number }[] {
  const out: { value: T; length: number }[] = [];
  for (const value of values) {
    const last = out[out.length - 1];
    if (last !== undefined && last.value === value) last.length += 1;
    else out.push({ value, length: 1 });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* (1) Breach / Submerged enemy cycle                                  */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (1) Breach / Submerged enemy cycle', () => {
  const SURFACE = 30;
  const WARN = 10;
  const UNDER = 40;
  const CYCLE = SURFACE + WARN + UNDER + WARN;
  const expectedState = (age: number): number => {
    const t = ((age % CYCLE) + CYCLE) % CYCLE;
    if (t < SURFACE) return 0;
    if (t < SURFACE + WARN) return 2;
    if (t < SURFACE + WARN + UNDER) return 1;
    return 2;
  };

  it('runs surface → ripple warning → submerged (intangible, never fires) → surfacing sonar on the unit clock', () => {
    const REG = registryWith(
      [enemy('sm_breacher', { layer: 'ground', submerge: { surfaceTicks: SURFACE, telegraphTicks: WARN, submergedTicks: UNDER }, attacks: [atk({ firstShotDelayTicks: 5, cooldownTicks: 5 })] })],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_breacher' as EnemyId, 34_560, 25_600);
    const samples: { readonly age: number; readonly state: number; readonly fired: number; readonly intangible: boolean }[] = [];
    for (let t = 0; t < 2 * CYCLE + 7; t++) {
      const bulletsBefore = activeBullets(world).length;
      tick(world, REG, 1);
      samples.push({ age: unit.ageTicks, state: unit.submergedState, fired: activeBullets(world).length - bulletsBefore, intangible: enemyIntangible(unit) });
    }
    // `ageTicks` advances inside the same tick the cycle reads it: every sample fits the authored clock at one
    // constant offset, whatever that tick order is.
    const offsets = [0, 1].filter((k) => samples.every((s) => s.state === expectedState(s.age - k)));
    // `ageTicks` is read one tick ahead of the cycle state (step 3b runs before the unit's own step).
    expect(offsets).toEqual([1]);
    // Two full cycles: surface / warning / submerged / warning in the authored lengths.
    expect(runs(samples.map((s) => s.state)).map((r) => [r.value, r.length])).toEqual([
      [0, SURFACE],
      [2, WARN],
      [1, UNDER],
      [2, WARN],
      [0, SURFACE],
      [2, WARN],
      [1, UNDER],
      [2, WARN],
      [0, 7],
    ]);
    // Submerged = intangible, and nothing was ever launched from under the surface.
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i] as (typeof samples)[number];
      if (s.state === 1) expect(s.fired, `tick ${i} (submerged)`).toBeLessThanOrEqual(0);
      expect(s.intangible, `tick ${i}`).toBe(s.state === 1);    }
    expect(samples.some((s) => s.fired > 0)).toBe(true);
  });

  it('a submerged unit absorbs no shots; the same shots land once it surfaces', () => {
    const REG = registryWith([enemy('sm_diver', { submerge: { surfaceTicks: 10, telegraphTicks: 4, submergedTicks: 60 } })], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_diver' as EnemyId, 34_560, 25_600);
    const hp0 = unit.hpSub;
    tickUntil(world, REG, () => unit.submergedState === 1, 40);
    expect(enemyIntangible(unit)).toBe(true);
    fireShotAt(world, REG, unit.x, unit.y, 1_000);
    expect(unit.hpSub).toBe(hp0);
    tickUntil(world, REG, () => unit.submergedState === 0, 120);
    expect(enemyIntangible(unit)).toBe(false);
    fireShotAt(world, REG, unit.x, unit.y, 1_000);
    expect(unit.hpSub).toBeLessThan(hp0);
  });
});

/* ------------------------------------------------------------------ */
/* (2) Linked Fence                                                    */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (2) Linked Fence', () => {
  const FENCER = enemy('sm_fencer', { linkFence: { maxRangeFx: 40_960 }, attacks: [FENCE_ATTACK] });

  it('partners are the nearest same-type units in range (uid tie-break) and span one dual-source beam that tracks both ends', () => {
    const REG = registryWith([FENCER], sector([segment()]));
    const world = makeWorld(REG);
    const a = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 25_600, 25_600);
    const b = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 51_200, 25_600);
    // Same distance to A as B, but a higher uid: B wins the tie; out of range for everyone else.
    const c = spawnUnit(world, REG, 'sm_fencer' as EnemyId, 25_600, 51_200);
    const far = spawnUnit(world, REG, 'sm_fencer' as EnemyId, PLAYFIELD_W_FX - 2_048, 85_000);
    tick(world, REG, 1);
    expect(a.linkPartnerEnemyUid).toBe(b.uid);
    expect(b.linkPartnerEnemyUid).toBe(a.uid);
    expect(c.linkPartnerEnemyUid).toBe(a.uid);
    expect(far.linkPartnerEnemyUid).toBe(-1);
    // First shot lands after the authored delay: every fencer spans ONE dual-source beam to its own partner
    // (never a volley at the pilot) — A↔B, B↔A and C↔A.
    tickUntil(world, REG, () => activeBullets(world).filter((x) => x.isBeam).length >= 3, 20);
    const beams = activeBullets(world).filter((x) => x.isBeam);
    expect(beams).toHaveLength(3);
    const beam = beams.find((x) => x.sourceEnemyUid === a.uid)!;
    expect(beam).toBeDefined();
    expect([beam.sourceEnemyUid, beam.secondarySourceEnemyUid].sort()).toEqual([a.uid, b.uid].sort());
    expect(beams.find((x) => x.sourceEnemyUid === c.uid)?.secondarySourceEnemyUid).toBe(a.uid);
    expect(beams.find((x) => x.sourceEnemyUid === far.uid)).toBeUndefined();
    expect(beam.lengthFx).toBe(25_600);
    expect(beam.telegraphTicks).toBeGreaterThan(0);
    // The beam keeps spanning its two live emitters as they move.
    b.x += 10_240;
    tick(world, REG, 1);
    expect(beam.active).toBe(true);
    expect(beam.lengthFx).toBe(35_840);
    expect(beam.x).toBe(a.x);
    expect(beam.angleAng).toBe(0);
    // Losing an endpoint snaps every fence that touched it the same tick (never an orphaned beam).
    a.hpSub = 0;
    tick(world, REG, 1);
    expect(beam.active).toBe(false);
    expect(activeBullets(world).filter((x) => x.isBeam && (x.sourceEnemyUid === a.uid || x.secondarySourceEnemyUid === a.uid))).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* (3) Shield Relay                                                    */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (3) Shield Relay', () => {
  const RELAY = enemy('sm_relay', { shieldRelay: { drBps: 7_000, radiusFx: 60_000, maxAllies: 2, staggerTicks: 45 } });
  const ALLY = enemy('sm_ally');

  it('projects 65–80% DR onto the ≤ 2 nearest allies (distance, then uid) inside the radius and never onto boss parts', () => {
    const REG = registryWith([RELAY, ALLY], sector([segment()]));
    const world = makeWorld(REG);
    const projector = spawnUnit(world, REG, 'sm_relay' as EnemyId, 34_560, 25_600);
    const near = spawnUnit(world, REG, 'sm_ally' as EnemyId, 44_800, 25_600);
    const tieLow = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560 - 10_240, 25_600);
    const tieHigh = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560, 25_600 + 10_240);
    const far = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560, 25_600 + 65_536);
    tick(world, REG, 1);
    expect(near.shieldedByUid).toBe(projector.uid);
    // tieLow / tieHigh sit at the same distance: the lower uid takes the second slot.
    expect(tieLow.shieldedByUid).toBe(projector.uid);
    expect(tieHigh.shieldedByUid).toBe(-1);
    expect(far.shieldedByUid).toBe(-1);
    expect(near.shieldedByUid === tieLow.shieldedByUid).toBe(true);
    // The projection is a real damage reduction on the recipient, from every direction.
    expect(enemyIncomingDamageBps(world, REG, near, near.x + 5_120, near.y)).toBe(BPS_ONE - 7_000);
    expect(enemyIncomingDamageBps(world, REG, near, near.x, near.y - 5_120)).toBe(BPS_ONE - 7_000);
    expect(enemyIncomingDamageBps(world, REG, tieHigh, tieHigh.x, tieHigh.y + 5_120)).toBe(BPS_ONE);
    expect(enemyIncomingDamageBps(world, REG, far, far.x, far.y + 5_120)).toBe(BPS_ONE);
    // The relay band is clamped to 65–80%.
    const CLAMP = registryWith(
      [enemy('sm_relay_hi', { shieldRelay: { drBps: 9_999, radiusFx: 60_000, maxAllies: SHIELD_RELAY_MAX_ALLIES, staggerTicks: 10 } }), ALLY],
      sector([segment()]),
    );
    const worldHi = makeWorld(CLAMP);
    const hi = spawnUnit(worldHi, CLAMP, 'sm_relay_hi' as EnemyId, 34_560, 25_600);
    const shielded = spawnUnit(worldHi, CLAMP, 'sm_ally' as EnemyId, 34_560 + 2_048, 25_600);
    tick(worldHi, CLAMP, 1);
    expect(enemyIncomingDamageBps(worldHi, CLAMP, shielded, shielded.x, shielded.y + 5_120)).toBe(BPS_ONE - SHIELD_RELAY_DR_MAX_BPS);
    expect(hi.shieldedByUid).toBe(-1);
    // Boss parts are never shielded, even with the projector parked on top of them.
    const BOSS = registryWith([RELAY, ALLY], sector([segment()]));
    const bossWorld = makeWorld(BOSS);
    spawnBoss(bossWorld, 'boss_s1_colossus', BOSS);
    const onBoss = spawnUnit(bossWorld, BOSS, 'sm_relay' as EnemyId, 34_560, 23_040);
    tick(bossWorld, BOSS, 130);
    expect(onBoss.active).toBe(true);
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = bossWorld.pools.enemies[i] as EnemySlot;
      if (slot.active && slot.bossPartId !== null) expect(slot.shieldedByUid).toBe(-1);
    }
  });

  it('losing the projector drops every recipient shield and staggers them for 45 ticks', () => {
    const REG = registryWith([RELAY, ALLY], sector([segment()]));
    const world = makeWorld(REG);
    const projector = spawnUnit(world, REG, 'sm_relay' as EnemyId, 34_560, 25_600);
    const a = spawnUnit(world, REG, 'sm_ally' as EnemyId, 44_800, 25_600);
    const b = spawnUnit(world, REG, 'sm_ally' as EnemyId, 34_560 + 20_480, 25_600);
    tick(world, REG, 1);
    expect([a.shieldedByUid, b.shieldedByUid]).toEqual([projector.uid, projector.uid]);
    // Shot down mid-projection (shields were handed out earlier this same tick): every recipient is staggered.
    fireShotAt(world, REG, projector.x, projector.y, 50_000);
    expect(projector.active).toBe(false);
    expect([a.shieldedByUid, b.shieldedByUid]).toEqual([-1, -1]);
    expect(enemyIncomingDamageBps(world, REG, a, a.x, a.y + 5_120)).toBe(BPS_ONE);
    expect(enemyJammedAt(a, world.tick)).toBe(true);
    expect(enemyJammedAt(b, world.tick)).toBe(true);
    for (let i = 0; i < 45; i++) tick(world, REG, 1);
    expect(enemyJammedAt(a, world.tick)).toBe(false);
    expect(enemyJammedAt(b, world.tick)).toBe(false);
    expect(SHIELD_RELAY_DR_MIN_BPS).toBeLessThanOrEqual(7_000);
  });
});

/* ------------------------------------------------------------------ */
/* (4) Directional Armor / Reflector stance                            */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (4) Directional Armor / Reflector stance', () => {
  it('frontal ±60° 80% DR unfolds on the charge, faces the nearest pilot and drops after the vent', () => {
    const REG = registryWith(
      [
        enemy('sm_bulwark', {
          directionalArmor: { drBps: 8_000, halfAngleAng: 171, stanceAttackIndex: 0, stanceLeadTicks: 20, stanceHoldTicks: 30 },
          attacks: [atk({ firstShotDelayTicks: 60, cooldownTicks: 600 })],
        }),
      ],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_bulwark' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 76_800);
    tick(world, REG, 10);
    expect(unit.stanceTicks).toBe(0);
    // Folded: every direction takes full damage.
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE);
    const openedAt = tickUntil(world, REG, () => unit.stanceTicks > 0, 80) + 10;
    // Unfolds `stanceLeadTicks` before the attack clock fires, facing the pilot straight below (+Y = 256).
    expect(openedAt).toBe(60 - 20);
    expect(unit.poseAngle1024).toBe(256);
    expect(unit.poseAngle1024).toBe(fxAtan2(pilotOf(world).y - unit.y, pilotOf(world).x - unit.x));
    // Open: frontal hits inside ±60° take 20%, everything outside the arc takes full damage.
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE - 8_000);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 3_620, unit.y + 3_620)).toBe(BPS_ONE - 8_000); // +45°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 3_620, unit.y + 3_620)).toBe(BPS_ONE - 8_000); // −45°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 4_352, unit.y + 2_721)).toBe(BPS_ONE - 8_000); // +58°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 4_352, unit.y + 2_721)).toBe(BPS_ONE - 8_000); // −58°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 4_642, unit.y + 2_164)).toBe(BPS_ONE); // +65°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x - 4_642, unit.y + 2_164)).toBe(BPS_ONE); // −65°
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y - 5_120)).toBe(BPS_ONE);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x + 5_120, unit.y)).toBe(BPS_ONE);
    // Holds through the charge, then folds.
    for (let i = 0; i < 29; i++) tick(world, REG, 1);
    expect(unit.stanceTicks).toBe(1);
    tick(world, REG, 1);
    expect(unit.stanceTicks).toBe(0);
    expect(enemyIncomingDamageBps(world, REG, unit, unit.x, unit.y + 5_120)).toBe(BPS_ONE);
  });

  it('a reflector stance answers each frontal hit from ≥ 48 px with one rate-limited counter; closer or flanking hits get none', () => {
    const REG = registryWith(
      [
        enemy('sm_prism', {
          directionalArmor: {
            drBps: 0,
            halfAngleAng: 128,
            stanceAttackIndex: 0,
            stanceLeadTicks: 10,
            stanceHoldTicks: 40,
            reflector: true,
            reflectAttack: atk({ firstShotDelayTicks: 1, cooldownTicks: 30 }),
          },
          attacks: [atk({ firstShotDelayTicks: 40, cooldownTicks: 600 })],
        }),
      ],
      sector([segment()]),
    );
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_prism' as EnemyId, 34_560, 25_600);
    placePilot(world, 34_560, 76_800);
    tickUntil(world, REG, () => unit.stanceTicks > 0, 80);
    expect(unit.poseAngle1024).toBe(256);
    const armor = (REG.enemies['sm_prism' as EnemyId] as EnemyDef).directionalArmor?.reflectAttack ?? null;
    // Inside 48 px: suppressed. Exactly 48 px and beyond: the authored counter, once per cooldown.
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + REFLECTOR_MIN_RANGE_FX - 1)).toBeNull();
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + REFLECTOR_MIN_RANGE_FX)).toEqual(armor);
    expect(reflectorAnswers(world, REG, unit, unit.x + 10_240, unit.y + 10_240)).toBeNull();
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y - 20_480)).toBeNull();
    for (let i = 0; i < 30; i++) tick(world, REG, 1);
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + 20_480)).toBeNull();
    // Out of the stance: silent again.
    tickUntil(world, REG, () => unit.stanceTicks === 0, 60);
    expect(reflectorAnswers(world, REG, unit, unit.x, unit.y + 20_480)).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* (5) Returning / Split-on-Death ordnance                             */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (5) Returning / Split-on-Death ordnance', () => {
  it('a returning round flies out, then steers back toward its muzzle at its own speed', () => {
    const REG = registryWith([enemy('sm_ace')], sector([segment()]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_ace' as EnemyId, 10_240, 10_240);
    placePilot(world, 60_000, 85_000);
    spawnEnemyAttack(
      world,
      unit.uid,
      unit.x,
      unit.y,
      atk({ firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 512, returnAfterTicks: 20, rangeFx: 200_000 }),
      false,
      REG,
    );
    const bullet = activeBullets(world)[0];
    expect(bullet).toBeDefined();
    const round = bullet as NonNullable<(typeof world.pools.enemyBullets)[number]>;
    expect(round.returnAfterTicks).toBe(20);
    const muzzleX = round.x;
    const muzzleY = round.y;
    const away = fxHypot(round.x - muzzleX, round.y - muzzleY);
    tick(world, REG, 10);
    const outDist = fxHypot(round.x - muzzleX, round.y - muzzleY);
    expect(away).toBe(0);
    // 10 ticks × 2 px/t along the Q8-quantized aim direction.
    expect(outDist).toBeGreaterThanOrEqual(5_050);
    expect(outDist).toBeLessThanOrEqual(5_120);
    // Homing leg: velocity points at the muzzle, speed kept (Q8 aim quantization may drop a unit or two).
    tickUntil(world, REG, () => round.ageTicks >= 20, 20);
    tick(world, REG, 2);
    expect(fxHypot(round.vx, round.vy)).toBeGreaterThanOrEqual(505);
    expect(fxHypot(round.vx, round.vy)).toBeLessThanOrEqual(512);
    const toMuzzleX = muzzleX - round.x;
    const toMuzzleY = muzzleY - round.y;
    expect(round.vx * toMuzzleX + round.vy * toMuzzleY).toBeGreaterThan(0);
    const beforeDist = fxHypot(toMuzzleX, toMuzzleY);
    tick(world, REG, 1);
    expect(fxHypot(muzzleX - round.x, muzzleY - round.y)).toBeLessThan(beforeDist);
  });

  it('split-on-death: braking cluster bomblets fan out of the wreck, arm over 12t and chain-detonate inside 44 px', () => {
    const SPLIT = {
      count: 4,
      spreadAng: 1024,
      speedFx: 384,
      brakeAfterTicks: 15,
      chainRadiusFx: SPLIT_CHAIN_RADIUS_FX,
      damageSub: 1_500,
      radiusFx: 512,
      maxAgeTicks: 400,
    };
    const make = (chainRadiusFx: number): { readonly world: WorldState; readonly REG: ContentRegistry } => {
      const REG = registryWith([enemy('sm_splitter', { splitOnDeath: { ...SPLIT, chainRadiusFx } })], sector([segment()]));
      const world = makeWorld(REG);
      const unit = spawnUnit(world, REG, 'sm_splitter' as EnemyId, 34_560, 25_600);
      placePilot(world, 34_560, PLAYER_MIN_Y_FX + 4_096);
      unit.hpSub = 0;
      tick(world, REG, 1);
      return { world, REG };
    };
    const { world, REG } = make(SPLIT_CHAIN_RADIUS_FX);
    let bomblets = activeBullets(world);
    expect(bomblets).toHaveLength(4);
    const uids = bomblets.map((b) => b.uid).sort((a, b) => a - b);
    for (const b of bomblets) {
      expect(b.ordnanceKind).toBe('mine');
      expect(b.telegraphTicks).toBe(12);
      expect(b.brakeAfterTicks).toBe(15);
      expect(b.chainRadiusFx).toBe(SPLIT_CHAIN_RADIUS_FX);
      expect(fxHypot(b.vx, b.vy)).toBe(384);
    }
    // The fan covers the four authored directions.
    expect(new Set(bomblets.map((b) => b.angleAng)).size).toBe(4);
    tickUntil(world, REG, () => bomblets.every((b) => fxHypot(b.vx, b.vy) === 0), 40);
    tickUntil(world, REG, () => bomblets.every((b) => b.telegraphTicks === 0), 20);
    bomblets = activeBullets(world);
    expect(bomblets).toHaveLength(4);
    // The pilot brushes one armed bomblet: its contact detonation wipes the whole cluster through the 44 px
    // chain, and the i-frames from the first blast keep the other three from hitting again.
    const target = bomblets[0]!;
    pilotOf(world).shieldCharges = 2;
    pilotOf(world).iFrames = 0;
    placePilot(world, target.x, target.y);
    tick(world, REG, 1);
    expect(activeBullets(world).filter((b) => uids.includes(b.uid))).toHaveLength(0);
    expect(pilotOf(world).shieldCharges).toBe(1);
    // Control: without the chain radius only the touched round goes up.
    const solo = make(0);
    tickUntil(solo.world, solo.REG, () => activeBullets(solo.world).every((b) => fxHypot(b.vx, b.vy) === 0 && b.telegraphTicks === 0), 60);
    const soloTarget = activeBullets(solo.world)[0]!;
    pilotOf(solo.world).shieldCharges = 2;
    pilotOf(solo.world).iFrames = 0;
    placePilot(solo.world, soloTarget.x, soloTarget.y);
    tick(solo.world, solo.REG, 1);
    expect(activeBullets(solo.world)).toHaveLength(3);
  });
});

/* ------------------------------------------------------------------ */
/* (6) Stage Vector / Vortex fields, fissures, lightning, blast doors  */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (6) Stage Vector / Vortex fields', () => {
  const EVENTS: readonly StageHazardEventDef[] = [
    { atTick: 10, kind: 'wind', forceFx: 999, telegraphTicks: 20, durationTicks: 30, xFx: 0 },
    { atTick: 10, kind: 'slag_jet', forceFx: 0, xFx: 20_480, halfWFx: 5_120, damageSub: 300, telegraphTicks: 10, durationTicks: 40 },
    { atTick: 10, kind: 'lightning_column', forceFx: 0, xFx: 48_640, halfWFx: 2_560, damageSub: 300, telegraphTicks: 5, durationTicks: 20 },
    { atTick: 10, kind: 'vortex_field', forceFx: 500, xFx: 34_560, yFx: 46_080, radiusFx: 40_960, telegraphTicks: 5, durationTicks: 80 },
    { atTick: 60, kind: 'solid_wall', forceFx: 256, xFx: 34_560, yFx: 61_440, radiusFx: 4_096, halfWFx: 1_024, telegraphTicks: 0, durationTicks: 300 },
  ];

  it('a telegraphed crosswind (≤ 80 fx/t) curves loose ordnance and drifts the pilot, never bullets or beams', () => {
    const REG = registryWith([enemy('sm_ace')], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    const unit = spawnUnit(world, REG, 'sm_ace' as EnemyId, 10_240, 10_240);
    placePilot(world, 10_240, 85_000);
    spawnEnemyAttack(world, unit.uid, unit.x, unit.y, atk({ ordnanceKind: 'mine', firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 0 }), false, REG);
    spawnEnemyAttack(world, unit.uid, unit.x + 2_560, unit.y, atk({ firstShotDelayTicks: 0, cooldownTicks: 1, bulletSpeedFx: 0 }), false, REG);
    const [mine, orb] = activeBullets(world) as [NonNullable<(typeof world.pools.enemyBullets)[number]>, NonNullable<(typeof world.pools.enemyBullets)[number]>];
    expect(mine.ordnanceKind).toBe('mine');
    expect(orb.ordnanceKind).toBe('none');
    const mineX = mine.x;
    // Calm until the event fires (the cue rides the firing tick), then a 20-tick telegraph with no force.
    tickUntil(world, REG, () => getEvents(world.events).some((e) => e.kind === 'wind_right'), 30);
    expect(world.stageMech.windTelegraphTicks).toBeGreaterThan(0);
    expect(world.stageWindForceFx).toBe(0);
    expect(mine.x).toBe(mineX);
    tickUntil(world, REG, () => world.stageWindForceFx !== 0, 30);
    // Live: the authored 999 is capped at MAX_STAGE_WIND_FORCE_FX (80 fx/t). The tick the wind rises already
    // carried everything once, so the drift is measured from here.
    expect(world.stageWindForceFx).toBe(MAX_STAGE_WIND_FORCE_FX);
    expect(world.stageMech.windActiveTicks).toBeLessThanOrEqual(30);
    const mineX0 = mine.x;
    const orbX0 = orb.x;
    const pilotX0 = pilotOf(world).x;
    tick(world, REG, 10);
    expect(mine.x - mineX0).toBe(10 * MAX_STAGE_WIND_FORCE_FX);
    expect(orb.x).toBe(orbX0);
    expect(pilotOf(world).x - pilotX0).toBeGreaterThan(0);
    expect(pilotOf(world).x - pilotX0).toBeLessThanOrEqual(10 * (Math.max(MAX_STAGE_WIND_FORCE_FX, 90) + 2));
    // The wind dies after its duration.
    tickUntil(world, REG, () => world.stageWindForceFx === 0, 40);
    expect(world.stageMech.windActiveTicks).toBe(0);
    const settledX = mine.x;
    tick(world, REG, 5);
    expect(mine.x).toBe(settledX);
  });

  it('fissures and lightning columns telegraph, then hurt only the pilot inside the column', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    placePilot(world, 20_480, 70_000);
    pilotOf(world).shieldCharges = 2;
    tickUntil(world, REG, () => hazardsOfKind(world, 'slag_jet').length === 1, 20);
    const jet = hazardsOfKind(world, 'slag_jet')[0]!;
    expect([jet.shape, jet.halfWFx, jet.halfHFx, jet.pilot]).toEqual(['rect', 5_120, PLAYFIELD_H_FX, -1]);
    expect(hazardsOfKind(world, 'lightning_column')[0]?.halfWFx).toBe(2_560);
    // Telegraph: standing in the fissure costs nothing until its last telegraph tick has run out.
    expect(jet.telegraphTicks).toBeGreaterThan(0);
    while (jet.telegraphTicks > 1) {
      pilotOf(world).iFrames = 0;
      placePilot(world, 20_480, 70_000);
      tick(world, REG, 1);
      expect(pilotOf(world).shieldCharges).toBe(2);
    }
    expect(jet.telegraphTicks).toBe(1);
    // Live column: one shield charge goes, then the pilot's i-frames carry them out.
    pilotOf(world).iFrames = 0;
    placePilot(world, 20_480, 70_000);
    tick(world, REG, 1);
    expect(pilotOf(world).shieldCharges).toBe(1);
    // Outside both columns (and after they burn out): untouched.
    pilotOf(world).iFrames = 0;
    pilotOf(world).shieldCharges = 2;
    placePilot(world, 34_560, 70_000);
    tick(world, REG, 1);
    expect(pilotOf(world).shieldCharges).toBe(2);
    tickUntil(world, REG, () => hazardsOfKind(world, 'slag_jet').length === 0, 80);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(0);
  });

  it('a vortex field (≤ 70 fx/t) pulls the pilot and loose medals to its centre and overcharges each medal exactly once', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    tickUntil(world, REG, () => hazardsOfKind(world, 'vortex_field').length === 1, 20);
    const vortex = hazardsOfKind(world, 'vortex_field')[0]!;
    expect(vortex.forceFx).toBe(MAX_VORTEX_FORCE_FX);
    expect(vortex.radiusFx).toBe(40_960);
    spawnPickup(world, 'medal', 34_560 + 20_480, 46_080, 200);
    spawnPickup(world, 'medal', 34_560 - 5_120, 46_080 + 60_000, 200);
    const [inside, outside] = world.pools.pickups.filter((pk) => pk.active);
    expect(inside).toBeDefined();
    expect(outside).toBeDefined();
    // Telegraph: nothing moves yet.
    tick(world, REG, 3);
    expect(inside!.x).toBe(34_560 + 20_480);
    expect(inside!.value).toBe(200);
    placePilot(world, 34_560 + 30_720, 46_080);
    // The tick the telegraph runs out already pulls (the field is stepped after the hazard clock).
    tickUntil(world, REG, () => vortex.telegraphTicks === 0, 10);
    const medalDist0 = fxHypot(vortex.x - inside!.x, vortex.y - inside!.y);
    const pilotDist0 = fxHypot(vortex.x - pilotOf(world).x, vortex.y - pilotOf(world).y);
    const outsideY = outside!.y;
    tick(world, REG, 1);
    const medalPull = medalDist0 - fxHypot(vortex.x - inside!.x, vortex.y - inside!.y);
    const pilotPull = pilotDist0 - fxHypot(vortex.x - pilotOf(world).x, vortex.y - pilotOf(world).y);
    // Radial pull of at most 70 fx/t (the idle pilot closes by 66–70; the medal's own 160 fx/t drift cuts
    // its radial closing to a little less, never past the cap).
    expect(pilotPull).toBeGreaterThan(MAX_VORTEX_FORCE_FX - 4);
    expect(pilotPull).toBeLessThanOrEqual(MAX_VORTEX_FORCE_FX);
    expect(medalPull).toBeGreaterThan(MAX_VORTEX_FORCE_FX - 12);
    expect(medalPull).toBeLessThanOrEqual(MAX_VORTEX_FORCE_FX);
    // Overcharged ×2 once, never compounding; the medal outside the field only drifts.
    expect(inside!.value).toBe(200 * VORTEX_MEDAL_MULT);
    tick(world, REG, 30);
    expect(inside!.value).toBe(200 * VORTEX_MEDAL_MULT);
    expect(outside!.value).toBe(200);
    expect(outside!.x).toBe(34_560 - 5_120);
    expect(outside!.y).toBe(outsideY);
  });

  it('stage blast doors are solid walls; a shattered door frees the wall and drops its hidden Medal Cache', () => {
    const REG = registryWith([], sector([segment(EVENTS)]));
    const world = makeWorld(REG);
    tickUntil(world, REG, () => hazardsOfKind(world, 'solid_wall').length === 1, 80);
    const door = hazardsOfKind(world, 'solid_wall')[0]!;
    expect(door.ownerUid).toBe(-1);
    expect(door.vx).toBe(256);
    // The spawn tick already spent one telegraph tick.
    expect(door.telegraphTicks).toBe(WALL_SPAWN_TELEGRAPH_TICKS - 1);
    const medalsBefore = world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal').length;
    triggerStageOnDeath(world, 'shatter_door', 0, 0, 0);
    expect(door.active).toBe(false);
    expect(world.pools.pickups.filter((pk) => pk.active && pk.kind === 'medal').length).toBe(medalsBefore + 5);
    expect(getEvents(world.events).some((e) => e.kind === 'shatter_door')).toBe(true);
  });

  it('interval events repeat on the segment clock and a segment change clears every stage hazard and the wind', () => {
    const REG = registryWith([], sector([segment([...EVENTS, { atTick: 5, kind: 'lightning_column', forceFx: 0, xFx: 60_000, halfWFx: 1_024, damageSub: 100, telegraphTicks: 0, durationTicks: 4, intervalTicks: 25 }]), segment()]));
    const world = makeWorld(REG);
    const seen = new Set<number>();
    let lastCount = 0;
    for (let t = 0; t < 70; t++) {
      tick(world, REG, 1);
      const live = hazardsOfKind(world, 'lightning_column');
      if (live.length > lastCount) for (const h of live) seen.add(h.uid);
      lastCount = live.length;
    }
    // The repeating column fired three times (ticks 6, 31, 56) alongside the single-shot column.
    expect(seen.size).toBe(4);
    expect(hazardsOfKind(world, 'vortex_field').length + hazardsOfKind(world, 'solid_wall').length).toBeGreaterThan(0);
    world.timeline.segmentIndex = 1;
    world.timeline.segmentTick = 0;
    tick(world, REG, 1);
    expect(world.pools.hazards.filter((h) => h.active).length).toBe(0);
    expect(world.stageWindForceFx).toBe(0);
    expect(world.stageMech.eventTimers).toEqual([]);
  });

  it('a hazard schedule is deterministic: two identical sorties hash identically every tick', () => {
    const REG = registryWith([enemy('sm_breacher', { submerge: { surfaceTicks: 12, telegraphTicks: 4, submergedTicks: 20 }, attacks: [atk({ firstShotDelayTicks: 9, cooldownTicks: 40 })] })], sector([segment(EVENTS)]));
    const a = makeWorld(REG);
    const b = makeWorld(REG);
    for (const w of [a, b]) {
      spawnUnit(w, REG, 'sm_breacher' as EnemyId, 25_600, 25_600);
      spawnUnit(w, REG, 'sm_breacher' as EnemyId, 43_520, 25_600);
    }
    for (let t = 0; t < 400; t++) {
      const input = t % 29 < 8 ? INPUT_BIT.FIRE | INPUT_BIT.LEFT : t % 17 < 5 ? INPUT_BIT.UP : 0;
      stepWorld(a, input, 0, REG);
      stepWorld(b, input, 0, REG);
      expect(computeStateHash(a)).toBe(computeStateHash(b));
    }
  });
});

/* ------------------------------------------------------------------ */
/* (7) Acquisition cones, death triggers & the lethal Reactor Trench   */
/* ------------------------------------------------------------------ */

describe('Stage mechanics — (7) Searchlights, death triggers & the Reactor Trench', () => {
  const SPOTTER = enemy('sm_spotter', {
    searchlight: { halfAngleAng: 64, sweepAngVelAng: 4, sweepHalfAng: 16, lockTicks: 30, railAttackIndex: 0 },
    attacks: [atk({ pattern: 'beam', isBeam: true, bindToSource: true, telegraphTicks: 24, durationTicks: 18, beamLengthFx: 92_160, bulletRadiusFx: 256, firstShotDelayTicks: 9_999, cooldownTicks: 9_999 })],
  });

  it('the searchlight sweeps a triangle wave around straight down, inside ± sweep half-angle', () => {
    expect(searchlightSweepAng(0, 4, 16)).toBe(256 - 16);
    expect(searchlightSweepAng(8, 4, 16)).toBe(256 + 16);
    expect(searchlightSweepAng(12, 4, 16)).toBe(256);
    expect(searchlightSweepAng(16, 4, 16)).toBe(256 - 16);
    expect(searchlightSweepAng(20, 4, 16)).toBe(256);
    expect(searchlightSweepAng(24, 4, 16)).toBe(256 + 16);
    expect(searchlightSweepAng(28, 4, 16)).toBe(256);
    expect(searchlightSweepAng(128, 4, 16)).toBe(256 - 16);
    let previous = searchlightSweepAng(0, 4, 16);
    for (let age = 1; age < 300; age++) {
      const ang = searchlightSweepAng(age, 4, 16);
      expect(ang).toBeGreaterThanOrEqual(256 - 16);
      expect(ang).toBeLessThanOrEqual(256 + 16);
      expect(Math.abs(ang - previous)).toBeLessThanOrEqual(4);
      previous = ang;
    }
  });

  it('a pilot held in the cone for `lockTicks` is sniped at their locked position, then cannot be re-locked for 150t', () => {
    const REG = registryWith([SPOTTER], sector([segment()]));
    const world = makeWorld(REG);
    const spotter = spawnUnit(world, REG, 'sm_spotter' as EnemyId, 34_560, 20_480);
    placePilot(world, 34_560, 20_480 + 40_960);
    pilotOf(world).iFrames = 9_999;
    tick(world, REG, 1);
    const cone = hazardsOfKind(world, 'searchlight_cone')[0];
    expect(cone?.ownerUid).toBe(spotter.uid);
    expect(cone?.forceFx).toBe(64);
    // 29 ticks in the cone: spotted, not yet locked.
    tick(world, REG, 28);
    expect(world.stageMech.searchlightSpotTicks[0]).toBe(29);
    expect(activeBullets(world)).toHaveLength(0);
    tick(world, REG, 1);
    expect(world.stageMech.searchlightSpotTicks[0]).toBe(0);
    expect(world.stageMech.searchlightCooldownTicks[0]).toBe(150);
    expect(getEvents(world.events).some((e) => e.kind === 'sniper_lock')).toBe(true);
    const rail = activeBullets(world)[0];
    expect(rail?.isBeam).toBe(true);
    expect(rail?.sourceEnemyUid).toBe(spotter.uid);
    expect(rail?.telegraphTicks).toBeGreaterThanOrEqual(22);
    expect(rail?.telegraphTicks).toBeLessThanOrEqual(24);
    // The rail launches from the searchlight along the locked line (the pilot sat straight below it).
    expect(rail?.x).toBe(spotter.x);
    expect(rail?.y).toBe(spotter.y);
    expect(rail?.angleAng).toBe(256);
    // Still standing in the beam: no second lock until the re-lock cooldown has run out (the spot clock keeps
    // counting while the pilot stays in the cone; only the lock is gated).
    tick(world, REG, 120);
    expect(world.stageMech.searchlightCooldownTicks[0]).toBe(30);
    expect(activeBullets(world).filter((b) => b.isBeam)).toHaveLength(0);
    tickUntil(world, REG, () => activeBullets(world).some((b) => b.isBeam), 80);
    expect(world.stageMech.searchlightCooldownTicks[0]).toBe(150);
    // A pilot outside the cone is never spotted, and the cone dies with its searchlight.
    const OUT = registryWith([SPOTTER], sector([segment()]));
    const outWorld = makeWorld(OUT);
    const outSpotter = spawnUnit(outWorld, OUT, 'sm_spotter' as EnemyId, 34_560, 20_480);
    placePilot(outWorld, 4_096, 20_480);
    tick(outWorld, OUT, 120);
    expect(outWorld.stageMech.searchlightSpotTicks[0]).toBe(0);
    expect(activeBullets(outWorld)).toHaveLength(0);
    expect(hazardsOfKind(outWorld, 'searchlight_cone')).toHaveLength(1);
    outSpotter.hpSub = 0;
    tick(outWorld, OUT, 1);
    expect(hazardsOfKind(outWorld, 'searchlight_cone')).toHaveLength(0);
  });

  it('`onDeathTrigger`: a slag surge wipes the ground units in its column, an arc discharge chains through 4 units, props break doors', () => {
    const REG = registryWith(
      [
        enemy('sm_prop_surge', { layer: 'ground', onDeathTrigger: 'slag_surge' }),
        enemy('sm_prop_arc', { onDeathTrigger: 'arc_discharge' }),
        enemy('sm_grunt', { layer: 'ground', maxHpSub: 5_000 }),
        enemy('sm_flyer', { maxHpSub: 5_000 }),
      ],
      sector([segment([{ atTick: 200, kind: 'solid_wall', forceFx: 0, xFx: 34_560, yFx: 61_440, radiusFx: 4_096, halfWFx: 1_024, telegraphTicks: 0, durationTicks: 900 }])]),
    );
    const world = makeWorld(REG);
    placePilot(world, 34_560, 85_000);
    const prop = spawnUnit(world, REG, 'sm_prop_surge' as EnemyId, 20_480, 30_720);
    const gruntIn = spawnUnit(world, REG, 'sm_grunt' as EnemyId, 22_480, 35_000);
    const gruntOut = spawnUnit(world, REG, 'sm_grunt' as EnemyId, 20_480 + 12_288 + 4_096, 35_000);
    const flyerIn = spawnUnit(world, REG, 'sm_flyer' as EnemyId, 20_480, 35_000);
    prop.hpSub = 0;
    tick(world, REG, 1);
    expect(prop.active).toBe(false);
    const surge = hazardsOfKind(world, 'slag_jet')[0];
    expect(surge?.pilot).toBe(0);
    // 30-tick telegraph, then the surge wipes the ground unit in its column (not the flyer, not the unit outside).
    tick(world, REG, 29);
    expect(gruntIn.hpSub).toBe(5_000);
    expect(surge?.telegraphTicks).toBe(1);
    tickUntil(world, REG, () => !gruntIn.active, 20);
    expect(gruntIn.active).toBe(false);
    expect(gruntOut.active).toBe(true);
    expect(gruntOut.hpSub).toBe(5_000);
    expect(flyerIn.hpSub).toBe(5_000);
    expect(pilotOf(world).stats.kills).toBe(1);
    // Arc discharge: nearest-first chain through up to 4 units inside 160 px of the last strike.
    const arcProp = spawnUnit(world, REG, 'sm_prop_arc' as EnemyId, 30_720, 20_480);
    const chain: EnemySlot[] = [];
    for (let i = 0; i < 6; i++) chain.push(spawnUnit(world, REG, 'sm_flyer' as EnemyId, 30_720 + 12_288 * (i + 1), 20_480));
    arcProp.hpSub = 0;
    tick(world, REG, 1);
    for (let i = 0; i < 4; i++) expect(chain[i]!.hpSub, `chain ${i}`).toBe(5_000 - 12_000);
    for (let i = 4; i < 6; i++) expect(chain[i]!.hpSub, `chain ${i}`).toBe(5_000);
    expect(hazardsOfKind(world, 'lightning_column')).toHaveLength(4);
    // The stage door opens for a prop that shatters it.
    tickUntil(world, REG, () => hazardsOfKind(world, 'solid_wall').length === 1, 220);
    expect(hazardsOfKind(world, 'solid_wall')).toHaveLength(1);
    triggerStageOnDeath(world, 'shatter_door', 0, 0, 0);
    expect(hazardsOfKind(world, 'solid_wall')).toHaveLength(0);
  });

  it('the Reactor Trench narrows to its end width, telegraphs before turning lethal, keeps a ≥ 96 px corridor and kills on contact', () => {
    const TRENCH: TrenchDef = { startHalfWFx: 34_560, endHalfWFx: 16_384, rampTicks: 60, telegraphTicks: 20 };
    const REG = registryWith([], sector([segment([], { trench: TRENCH })]));
    const world = makeWorld(REG);
    tick(world, REG, 1);
    const walls = hazardsOfKind(world, 'trench_wall');
    expect(walls).toHaveLength(2);
    const [left, right] = walls as [typeof walls[number], typeof walls[number]];
    const corridor = (): number => right.x - right.halfWFx - (left.x + left.halfWFx);
    // Open at the start of the ramp (clamped to field/2 − 48 px so both walls keep a body), then narrows to
    // the authored end width.
    expect(corridor()).toBe(2 * (divTrunc(PLAYFIELD_W_FX, 2) - SOLID_WALL_CORRIDOR_FX));
    tickUntil(world, REG, () => world.timeline.segmentTick >= 60, 70);
    expect(corridor()).toBe(2 * 16_384);
    expect(corridor()).toBeGreaterThanOrEqual(2 * SOLID_WALL_CORRIDOR_FX);
    expect(left.damageSub).toBe(999_999);
    // Grace: the walls telegraph for 20 ticks before contact means anything.
    const GRACE = registryWith([], sector([segment([], { trench: { ...TRENCH, rampTicks: 1, telegraphTicks: 20 } })]));
    const graceWorld = makeWorld(GRACE);
    tick(graceWorld, GRACE, 1);
    const graceLeft = hazardsOfKind(graceWorld, 'trench_wall').find((h) => h.budgetRemainingSub < 0)!;
    // Grace: the walls telegraph for 20 ticks before contact means anything (the tick the telegraph runs out
    // is already lethal, so the pilot only stands inside while more than one telegraph tick is left).
    while (graceLeft.telegraphTicks > 1) {
      placePilot(graceWorld, 5_120, 60_000);
      pilotOf(graceWorld).iFrames = 0;
      tick(graceWorld, GRACE, 1);
      expect(pilotOf(graceWorld).shieldCharges).toBe(pilotOf(world).shieldCharges);
    }
    // Lethal after the grace: a shield charge absorbs one contact, a bare pilot dies.
    const shieldsBefore = pilotOf(graceWorld).shieldCharges;
    let waited = 0;
    while (pilotOf(graceWorld).shieldCharges === shieldsBefore && waited < 10) {
      pilotOf(graceWorld).iFrames = 0;
      placePilot(graceWorld, 5_120, 60_000);
      tick(graceWorld, GRACE, 1);
      waited += 1;
    }
    expect(waited).toBeLessThan(10);
    expect(pilotOf(graceWorld).shieldCharges).toBe(shieldsBefore - 1);
    const death = registryWith([], sector([segment([], { trench: { ...TRENCH, rampTicks: 1, telegraphTicks: 0 } })]));
    const deathWorld = makeWorld(death);
    tick(deathWorld, death, 1);
    const p = pilotOf(deathWorld);
    p.shieldCharges = 0;
    p.bombs = 0;
    p.lives = 1;
    p.iFrames = 0;
    placePilot(deathWorld, 5_120, 60_000);
    tick(deathWorld, death, 2);
    expect(p.status === 'Eliminated' || deathWorld.phase === 'GameOver').toBe(true);
    // The corridor never closes below 2 × 48 px, even with an over-narrow authored end width.
    const NARROW = registryWith([], sector([segment([], { trench: { startHalfWFx: 34_560, endHalfWFx: 1_000, rampTicks: 30, telegraphTicks: 0 } })]));
    const narrowWorld = makeWorld(NARROW);
    tick(narrowWorld, NARROW, 40);
    const [narrowLeft, narrowRight] = hazardsOfKind(narrowWorld, 'trench_wall') as [typeof walls[number], typeof walls[number]];
    expect(narrowRight.x - narrowRight.halfWFx - (narrowLeft.x + narrowLeft.halfWFx)).toBe(2 * SOLID_WALL_CORRIDOR_FX);
    // Boss-owned blast walls are a different owner than the stage doors and trench.
    spawnSolidWall(world, { id: 9, xFx: 34_560, yFx: 46_080, halfWFx: 2_048, halfHFx: 1_024, vxFx: 0 }, -2);
    expect(hazardsOfKind(world, 'solid_wall')[0]?.ownerUid).toBe(-2);
  });
});
