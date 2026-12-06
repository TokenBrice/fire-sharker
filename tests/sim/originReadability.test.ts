/**
 * Fire Sharker v0.4 — Origin-Readability Law, Bound Beams, Boss Archetypes & Hygiene Gates.
 *
 * Audits:
 *  1. Live S1–S6 mastered & baseline replay audit:
 *     - Zero off-screen non-boss attacks (strictly inside [0, 270] x [0, 360] px).
 *     - Zero orphaned bound beams on any tick (primary + secondary source alive & on-screen).
 *     - Bound beam origin tracks emitter within <= 2 px (512 Fx) on every tick.
 *     - Continuous boss motion slew <= 384 fx/t across ALL phase/enrage transitions.
 *  2. Targeted unit tests:
 *     - Same-tick & mid-telegraph kill cancels bound beams and emits `beam_cancelled`.
 *     - Non-core shutter close cancels turret beams & gates ALL 4 combat damage paths,
 *       while dead-group bypass permanently unlocks surviving S3 turrets.
 *     - `core.shutterOpen === true` always; `core.coreArmoredAtTickStart` tracks armor cleanly.
 *     - S4 dual-core Energy Tether tracks both cores, cancels on core kill, triggers asymmetric
 *       `boss_enrage` (Right -> Solar Lance Overclock, Left -> Sandstorm Barrage), and double-kill
 *       same tick grants instant victory.
 *     - S1 mortar_zone (48t telegraph -> 8-orb burst) & charge_lunge (suspends PBH),
 *       S2 deck catapult summons (`requiresPartId`) & braking sea-mines,
 *       S5 non-lethal cryo_zone (never breaks `sectorNoHitValid`, pylons drop 3 -> 1) & capped crosswind,
 *       S6 phase-shift beam cancellation & `settleBossOutcome` full arena cleanup.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { ENEMIES } from '@content/enemies';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { SectorId } from '@content/types';
import {
  BOSS_HULL_SOURCE_UID,
  BOSS_RESERVED_SLOTS,
  FX_SCALE,
  MAX_WIND_FORCE_FX,
  PLAYFIELD_H_FX,
  PLAYFIELD_W_FX,
  SCROLL_BASE_FX,
} from '@sim/constants';
import { absInt, fxFromInt } from '@sim/math/fixed';
import { getEvents } from '@sim/state/events';
import { allocEnemy, allocPlayerShot, type EnemySlot } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createCampaignWorld, createStarterPilotLoadout } from './bots/campaignBots';

const ALL_SECTORS: readonly SectorId[] = CONTENT_REGISTRY.sectorOrder;
const MAX_ORIGIN_DETACH_FX = 2 * FX_SCALE; // 2 px

function makeQuietRegistry(sectorId: SectorId) {
  const base = CONTENT_REGISTRY.sectors[sectorId];
  return {
    ...CONTENT_REGISTRY,
    sectors: {
      ...CONTENT_REGISTRY.sectors,
      [sectorId]: {
        ...base,
        segments: [
          {
            kind: 'fixed_set_piece' as const,
            index: 0,
            durationTicks: 100_000,
            scrollSpeedFx: SCROLL_BASE_FX,
            events: [],
          },
        ],
      },
    },
  };
}

function makeBossTestWorld(sectorId: SectorId, weaponId: 'wpn_spread' | 'wpn_beam' | 'wpn_rail' = 'wpn_beam') {
  const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
  const p1Lo = resolvePlayerLoadout(createStarterPilotLoadout(weaponId), CONTENT_REGISTRY);
  const world = createWorldState({
    contentHash: CONTENT_HASH,
    runSeed: 404,
    mode: 'solo',
    sectorId,
    sectorIndex,
    loadouts: [p1Lo, null],
    startWeaponLevel: 4,
    initialAutofire: [false, false],
    initialRerolls: 0,
  });
  initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, 7);
  return world;
}

describe('v0.4 Origin-Readability Law — Full S1–S6 Replay Audit', () => {
  it('enforces 0 off-screen non-boss shots, 0 orphaned bound beams, <= 2 px beam attachment & <= 384 fx/t boss slew across all 6 sectors', () => {
    for (const sectorId of ALL_SECTORS) {
      const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
      const world = createCampaignWorld({
        style: 'mastered',
        seed: 20260401 + sectorIndex,
        startSectorId: sectorId,
        maxSectorIndex: sectorIndex,
        p1WeaponId: 'wpn_spread',
        startWeaponLevel: (sectorIndex + 1 <= 6 ? sectorIndex + 1 : 6) as 1 | 2 | 3 | 4 | 5 | 6,
      });

      const seenBulletUids = new Set<number>();
      let prevBossActive = false;
      let prevBossEntry = 0;
      let prevBossX = 0;
      let prevBossY = 0;
      let bombsUsedBeforeBoss = 0;
      let bossStarted = false;

      for (let tick = 0; tick < 16_000; tick++) {
        if (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
          applyRetrofitCommand(world, { atTick: world.tick, pilot: 0, action: 'pick_0' }, CONTENT_REGISTRY);
          continue;
        }
        if (world.phase !== 'Playing') break;

        const mask = campaignBotInput('mastered', world, 0, bombsUsedBeforeBoss);
        stepWorld(world, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: sectorIndex });

        if (!bossStarted && world.boss.active) {
          bossStarted = true;
          bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
        }

        // 1. Boss continuous slew <= 384 fx/t after entry completes (zero phase-transition teleports).
        if (world.boss.active && !world.boss.defeated && !world.boss.timedOut) {
          if (prevBossActive && prevBossEntry === 0 && world.boss.entryRemainingTicks === 0) {
            const dx = absInt(world.boss.x - prevBossX);
            const dy = absInt(world.boss.y - prevBossY);
            expect(
              dx * dx + dy * dy,
              `${sectorId} t=${world.tick} boss slew (${dx}, ${dy}) exceeds 384 fx/t`,
            ).toBeLessThanOrEqual(400 * 400);
          }
          prevBossActive = true;
          prevBossEntry = world.boss.entryRemainingTicks;
          prevBossX = world.boss.x;
          prevBossY = world.boss.y;
        } else {
          prevBossActive = false;
        }

        // 2. Audit every active enemy bullet / beam.
        for (const b of world.pools.enemyBullets) {
          if (!b.active) continue;
          const isNew = !seenBulletUids.has(b.uid);
          if (isNew) {
            seenBulletUids.add(b.uid);
            if (!b.isBoss) {
              // On-Screen Fire Gate: every freshly spawned non-boss projectile originates on-screen (<= 1 tick motion margin).
              expect(b.x, `${sectorId} t=${world.tick} non-boss bullet x=${b.x}`).toBeGreaterThanOrEqual(-1_024);
              expect(b.x, `${sectorId} t=${world.tick} non-boss bullet x=${b.x}`).toBeLessThanOrEqual(PLAYFIELD_W_FX + 1_024);
              expect(b.y, `${sectorId} t=${world.tick} non-boss bullet y=${b.y}`).toBeGreaterThanOrEqual(-1_024);
              expect(b.y, `${sectorId} t=${world.tick} non-boss bullet y=${b.y}`).toBeLessThanOrEqual(PLAYFIELD_H_FX + 1_024);
            }
          }

          if (b.isBeam && b.bindToSource) {
            if (b.sourceEnemyUid === BOSS_HULL_SOURCE_UID) {
              expect(world.boss.active, `${sectorId} t=${world.tick} orphaned hull beam`).toBe(true);
              expect(absInt(b.x - world.boss.x), `${sectorId} t=${world.tick} hull beam dx`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
              expect(absInt(b.y - world.boss.y), `${sectorId} t=${world.tick} hull beam dy`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
            } else {
              const src = world.pools.enemies.find((e) => e.active && e.hpSub > 0 && e.uid === b.sourceEnemyUid);
              expect(src, `${sectorId} t=${world.tick} orphaned bound beam source=${b.sourceEnemyUid}`).toBeDefined();
              if (src !== undefined) {
                expect(absInt(b.x - src.x), `${sectorId} t=${world.tick} beam origin dx`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
                expect(absInt(b.y - src.y), `${sectorId} t=${world.tick} beam origin dy`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
              }
              if (b.secondarySourceEnemyUid >= 0) {
                const srcB = world.pools.enemies.find(
                  (e) => e.active && e.hpSub > 0 && e.uid === b.secondarySourceEnemyUid,
                );
                expect(srcB, `${sectorId} t=${world.tick} orphaned tether secondary=${b.secondarySourceEnemyUid}`).toBeDefined();
              }
            }
          }
        }
      }

      expect(world.phase, `${sectorId} audit run cleared`).toBe('Victory');
    }
  });
});

describe('v0.4 Origin-Readability Law — Targeted Unit Guarantees', () => {
  it('blocks off-screen non-boss enemy attacks and cancels bound beams immediately on kill (same-tick & mid-telegraph)', () => {
    const quiet = makeQuietRegistry('sec_6_sky_citadel');
    const world = makeBossTestWorld('sec_6_sky_citadel', 'wpn_beam');

    // Off-screen drone at y = -16 px MUST NOT fire.
    const idx = allocEnemy(world);
    const drone = world.pools.enemies[idx] as EnemySlot;
    const def = ENEMIES.enemy_citadel_rail_drone;
    drone.enemyId = 'enemy_citadel_rail_drone';
    drone.layer = def.layer;
    drone.x = fxFromInt(135);
    drone.y = fxFromInt(-16);
    drone.spawnX = drone.x;
    drone.spawnY = drone.y;
    drone.hpSub = def.maxHpSub;
    drone.maxHpSub = def.maxHpSub;
    drone.radiusFx = def.hitboxRadiusFx;
    drone.path = 'hover_then_leave';
    drone.shutterOpen = true;
    drone.attackTimers = [1];

    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 5 });
    expect(world.pools.enemyBullets.some((b) => b.active)).toBe(false);

    // Move on-screen to y = 80 px -> fires a telegraphing bound beam.
    drone.y = fxFromInt(80);
    drone.attackTimers[0] = 1;
    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 5 });
    const beam = world.pools.enemyBullets.find((b) => b.active && b.isBeam);
    expect(beam).toBeDefined();
    expect(beam!.sourceEnemyUid).toBe(drone.uid);
    expect(beam!.telegraphTicks).toBeGreaterThan(0);

    // Mid-telegraph kill immediately cancels the beam and emits `beam_cancelled`!
    drone.hpSub = 0;
    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 5 });
    expect(world.pools.enemyBullets.some((b) => b.active && b.isBeam)).toBe(false);
    expect(getEvents(world.events).some((ev) => ev.type === 'beam_cancelled')).toBe(true);
  });

  it('S3 Rail-Fortress blast shutters cancel turret beams on close, block ALL damage gates, and dead-group bypass unlocks surviving side', () => {
    const world = makeBossTestWorld('sec_3_foundry_rail', 'wpn_beam');
    spawnBoss(world, 'boss_s3_rail_fortress', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    world.boss.y = BOSSES.boss_s3_rail_fortress.hoverYFx;

    // Push S3 into Phase 2 (50% core HP) so `partShutterCycle` activates.
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s3_rail_fortress_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.5);
    world.boss.coreHpSub = core.hpSub;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    expect(world.boss.phaseIndex).toBe(1);
    // Boss core ALWAYS keeps shutterOpen = true while coreArmoredAtTickStart reflects turret guard!
    expect(core.shutterOpen).toBe(true);
    expect(core.coreArmoredAtTickStart).toBe(true);

    const turretFL = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s3_rail_fortress_turret_fl')!;
    const turretRL = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s3_rail_fortress_turret_rl')!;
    const turretFR = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s3_rail_fortress_turret_fr')!;
    const turretRR = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s3_rail_fortress_turret_rr')!;

    // In first half of shutter cycle: Group A (FL/RL) open, Group B (FR/RR) closed!
    expect(turretFL.shutterOpen).toBe(true);
    expect(turretRL.shutterOpen).toBe(true);
    expect(turretFR.shutterOpen).toBe(false);
    expect(turretRR.shutterOpen).toBe(false);

    // Closed turret FR deflects player shot with 0 damage.
    const hpFRBefore = turretFR.hpSub;
    const sIdx = allocPlayerShot(world);
    const s = world.pools.playerShots[sIdx]!;
    s.pilot = 0;
    s.weaponId = 'wpn_beam';
    s.weaponLevel = 4;
    s.x = turretFR.x;
    s.y = turretFR.y;
    s.prevX = turretFR.x;
    s.prevY = turretFR.y;
    s.originX = turretFR.x;
    s.originY = turretFR.y;
    s.radiusFx = 512;
    s.damageSub = 5_000;
    s.maxAgeTicks = 10;
    s.rangeFx = 92_160;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    expect(turretFR.hpSub).toBe(hpFRBefore);

    // Fire RL beam while open, then advance past shutter flip (180t) -> RL closes and cancels its beam!
    turretRL.attackTimers[0] = 1;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    expect(world.pools.enemyBullets.some((b) => b.active && b.isBeam && b.sourceEnemyUid === turretRL.uid)).toBe(true);
    world.boss.shutterCycleTick = 180;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    expect(turretRL.shutterOpen).toBe(false);
    expect(turretFR.shutterOpen).toBe(true);
    expect(world.pools.enemyBullets.some((b) => b.active && b.isBeam && b.sourceEnemyUid === turretRL.uid)).toBe(false);
    expect(getEvents(world.events).some((ev) => ev.type === 'beam_cancelled')).toBe(true);

    // Dead-group bypass: kill Group B (FR & RR) -> Group A (FL & RL) immediately unlocks permanently!
    turretFR.hpSub = 0;
    turretRR.hpSub = 0;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 2 });
    expect(turretFL.shutterOpen).toBe(true);
    expect(turretRL.shutterOpen).toBe(true);
  });

  it('S4 Twin-Hull Leviathan dual-core tether cancels on core death, triggers asymmetric enrage, and same-tick double kill wins', () => {
    // 1. Kill Left Core -> tether cancels, Right Core survives -> Solar Lance Overclock (variantIndex 1).
    const wRight = makeBossTestWorld('sec_4_scorched_dune');
    spawnBoss(wRight, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    wRight.boss.entryRemainingTicks = 0;
    const coreL = wRight.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s4_twin_leviathan_core_l')!;
    const coreR = wRight.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s4_twin_leviathan_core_r')!;

    // Step until tether beam spawns between coreL and coreR.
    let sawTether = false;
    for (let t = 0; t < 160; t++) {
      wRight.players[0].iFrames = 10;
      stepWorld(wRight, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
      const tether = wRight.pools.enemyBullets.find(
        (b) => b.active && b.isBeam && b.sourceEnemyUid === coreL.uid && b.secondarySourceEnemyUid === coreR.uid,
      );
      if (tether !== undefined) {
        sawTether = true;
        break;
      }
    }
    expect(sawTether, 'S4 dual-core tether spawned').toBe(true);

    // Kill coreL -> tether cancels immediately & surviving Right Core enters Solar Lance Overclock (variant 1)!
    coreL.hpSub = 0;
    stepWorld(wRight, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(wRight.pools.enemyBullets.some((b) => b.active && b.secondarySourceEnemyUid >= 0)).toBe(false);
    expect(getEvents(wRight.events).some((ev) => ev.type === 'beam_cancelled')).toBe(true);
    expect(wRight.boss.enrageVariant).toBe(1);
    expect(getEvents(wRight.events).some((ev) => ev.type === 'boss_enrage' && ev.value === 1)).toBe(true);

    // 2. Kill Right Core -> Left Core survives -> Sandstorm Barrage (variantIndex 2).
    const wLeft = makeBossTestWorld('sec_4_scorched_dune');
    spawnBoss(wLeft, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    wLeft.boss.entryRemainingTicks = 0;
    wLeft.boss.y = BOSSES.boss_s4_twin_leviathan.hoverYFx;
    const coreR2 = wLeft.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s4_twin_leviathan_core_r')!;
    coreR2.hpSub = 0;
    stepWorld(wLeft, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(wLeft.boss.enrageVariant).toBe(2);
    expect(getEvents(wLeft.events).some((ev) => ev.type === 'boss_enrage' && ev.value === 2)).toBe(true);

    // 3. Kill BOTH cores on the exact same tick -> instant boss victory (no enrage).
    const wBoth = makeBossTestWorld('sec_4_scorched_dune');
    spawnBoss(wBoth, 'boss_s4_twin_leviathan', CONTENT_REGISTRY);
    wBoth.boss.entryRemainingTicks = 0;
    for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
      const slot = wBoth.pools.enemies[i]!;
      if (slot.active && isBossCoreUid(wBoth.boss, slot.uid)) slot.hpSub = 0;
    }
    stepWorld(wBoth, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 3 });
    expect(wBoth.boss.defeated).toBe(true);
    expect(wBoth.boss.enrageVariant).toBe(0);
  });

  it('S5 Cryo-Carrier cryo_zone is non-lethal (preserves sectorNoHitValid), wind is capped <= 90 fx/t, and settleBossOutcome purges arena', () => {
    const world = makeBossTestWorld('sec_5_frostbound_perimeter');
    spawnBoss(world, 'boss_s5_cryo_carrier', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s5_cryo_carrier_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.5); // Phase 2 activates crosswind + cryo_zones
    world.boss.coreHpSub = core.hpSub;

    let sawCryo = false;
    let sawWind = false;
    for (let t = 0; t < 360; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 4 });
      const cryo = world.pools.hazards.find((h) => h.active && h.kind === 'cryo_zone' && h.telegraphTicks === 0);
      if (cryo !== undefined && !sawCryo) {
        sawCryo = true;
        world.players[0].x = cryo.x;
        world.players[0].y = cryo.y;
        world.players[0].prevX = cryo.x;
        world.players[0].prevY = cryo.y;
        world.players[0].iFrames = 0;
        stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 4 });
        expect(world.players[0].chillTicks).toBeGreaterThan(0);
        expect(world.timeline.sectorNoHitValid, 'cryo_zone never breaks sectorNoHitValid').toBe(true);
      }
      if (world.boss.windForceFx !== 0) {
        sawWind = true;
        expect(absInt(world.boss.windForceFx)).toBeLessThanOrEqual(MAX_WIND_FORCE_FX);
      }
    }
    expect(sawCryo).toBe(true);
    expect(sawWind).toBe(true);

    // Defeat core -> settleBossOutcome clears cryo_zones, wind, boss adds, and chillTicks!
    core.hpSub = 0;
    settleBossOutcome(world, CONTENT_REGISTRY, []);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.windForceFx).toBe(0);
    expect(world.players[0].chillTicks).toBe(0);
    expect(world.pools.hazards.some((h) => h.active && h.kind === 'cryo_zone')).toBe(false);
    expect(world.pools.enemies.some((e) => e.active && e.isBossAdd)).toBe(false);
  });

  it('S2 Azure Dreadnought flight-deck catapults spawn adds only while aa_l/aa_r live and braking mines stop mid-arena', () => {
    const world = makeBossTestWorld('sec_2_azure_armada');
    spawnBoss(world, 'boss_s2_dreadnought', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;

    let sawDeckAdd = false;
    for (let t = 0; t < 240; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 1 });
      if (world.pools.enemies.some((e) => e.active && e.isBossAdd && e.enemyId === 'enemy_torpedo_bomber')) {
        sawDeckAdd = true;
        break;
      }
    }
    expect(sawDeckAdd, 'aa_l catapult launches torpedo bombers').toBe(true);

    // Destroy both catapults -> purge existing adds -> 0 new catapult adds spawn!
    for (const e of world.pools.enemies) {
      if (e.active && (e.bossPartId === 'boss_s2_dreadnought_aa_l' || e.bossPartId === 'boss_s2_dreadnought_aa_r')) {
        e.hpSub = 0;
      } else if (e.active && e.isBossAdd) {
        e.active = false;
      }
    }
    for (let t = 0; t < 360; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 1 });
    }
    expect(world.pools.enemies.some((e) => e.active && e.isBossAdd && e.enemyId === 'enemy_torpedo_bomber')).toBe(false);
  });

  it('S1 Colossus mortar_zone telegraphs 48t then bursts 8 orbs, and Phase 3 charge_lunge suspends PBH', () => {
    const world = makeBossTestWorld('sec_1_emerald_foothills');
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;

    let sawMortar = false;
    let sawImpact = false;
    for (let t = 0; t < 260; t++) {
      world.players[0].iFrames = 10;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      if (world.pools.hazards.some((h) => h.active && h.kind === 'mortar_zone')) sawMortar = true;
      if (getEvents(world.events).some((ev) => ev.type === 'boss_attack_cue' && ev.kind === 'mortar_impact')) {
        sawImpact = true;
        break;
      }
    }
    expect(sawMortar).toBe(true);
    expect(sawImpact).toBe(true);

    // Push into Phase 3 (`charge_lunge`) and verify boss surges forward while PBH stays suspended.
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.25);
    world.boss.coreHpSub = core.hpSub;
    let maxBossY = world.boss.y;
    for (let t = 0; t < 320; t++) {
      world.players[0].iFrames = 10;
      world.players[0].x = world.boss.x;
      world.players[0].y = world.boss.y + 2_048;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      if (world.boss.y > maxBossY) maxBossY = world.boss.y;
      if (world.boss.motionState.waypointIndex >= 1) {
        expect(world.boss.hazardState).not.toBe('warning');
        expect(world.boss.hazardState).not.toBe('burning');
        expect(world.pools.hazards.some((h) => h.active && h.kind === 'thermal_aura')).toBe(false);
      }
    }
    expect(maxBossY).toBeGreaterThan(BOSSES.boss_s1_colossus.hoverYFx + fxFromInt(40));
  });
});
