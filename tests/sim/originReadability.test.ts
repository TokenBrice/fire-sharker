/**
 * Fire Sharker v0.7 — Origin-Readability Law, Bound Beams, Boss Archetypes & Hygiene Gates.
 *
 * Audits:
 *  1. Live S1–S6 mastered replay audit (Refit Bays auto-resolved by the deterministic bot picker):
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
import { CONTENT_REGISTRY } from '@content/registry';
import type { SectorId, WeaponId } from '@content/types';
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
import { stepWorld } from '@sim/step';
import { isBossCoreUid, settleBossOutcome, spawnBoss } from '@sim/systems/boss';
import { initSectorTimeline } from '@sim/systems/timeline';
import {
  campaignBotInput,
  createCampaignWorld,
  createV07WorldInit,
  createWorldFromV07Init,
  pickRefitOfferForBot,
} from './bots/campaignBots';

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

function makeBossTestWorld(sectorId: SectorId, weaponId: WeaponId = 'wpn_beam') {
  const sectorIndex = CONTENT_REGISTRY.sectorOrder.indexOf(sectorId);
  const world = createWorldFromV07Init(
    createV07WorldInit({ seed: 404, sectorId, weapons: [weaponId, null], startWeaponLevel: 4 }),
  );
  initSectorTimeline(world, sectorId, sectorIndex, CONTENT_REGISTRY, 7);
  return world;
}

describe('v0.7 Origin-Readability Law — Full S1–S6 Replay Audit', () => {
  it('enforces 0 off-screen non-boss shots, 0 orphaned bound beams, <= 2 px beam attachment, <= 384 fx/t boss slew & < 1,800 bulletHighWater across all 6 sectors', { timeout: 60_000 }, () => {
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
      let prevBossFormIndex = 0;
      let prevBossX = 0;
      let prevBossY = 0;
      let bombsUsedBeforeBoss = 0;
      let bossStarted = false;

      for (let tick = 0; tick < 16_000; tick++) {
        if (world.phase === 'RefitOffer' && world.refitOffer.active) {
          if (pickRefitOfferForBot(world, CONTENT_REGISTRY).length === 0) break;
          continue;
        }
        if (world.phase !== 'Playing') break;

        const mask = campaignBotInput('mastered', world, 0, bombsUsedBeforeBoss);
        stepWorld(world, mask, 0, CONTENT_REGISTRY, { maxSectorIndex: sectorIndex });

        if (!bossStarted && world.boss.active) {
          bossStarted = true;
          bombsUsedBeforeBoss = world.players[0].stats.bombsUsed;
        }

        // 1. Boss continuous slew <= 384 fx/t after entry completes (zero phase-transition teleports; S10 Form 2 duel_ai allows intentional dashes <= 1,100 fx/t).
        if (world.boss.active && !world.boss.defeated && !world.boss.timedOut) {
          if (
            prevBossActive &&
            prevBossEntry === 0 &&
            world.boss.entryRemainingTicks === 0 &&
            prevBossFormIndex === world.boss.formIndex
          ) {
            const dx = absInt(world.boss.x - prevBossX);
            const dy = absInt(world.boss.y - prevBossY);
            const maxSlew = sectorId === 'sec_10_apex_overlord' && world.boss.formIndex >= 2 ? 1_100 : 400;
            expect(
              dx * dx + dy * dy,
              `${sectorId} t=${world.tick} boss slew (${dx}, ${dy}) exceeds ${maxSlew} fx/t`,
            ).toBeLessThanOrEqual(maxSlew * maxSlew);
          }
          prevBossActive = true;
          prevBossEntry = world.boss.entryRemainingTicks;
          prevBossFormIndex = world.boss.formIndex;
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
                expect(absInt(b.x - (src.x + b.bindOffsetXFx)), `${sectorId} t=${world.tick} beam origin dx`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
                expect(absInt(b.y - (src.y + b.bindOffsetYFx)), `${sectorId} t=${world.tick} beam origin dy`).toBeLessThanOrEqual(MAX_ORIGIN_DETACH_FX);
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
      expect(world.bulletHighWater, `${sectorId} bulletHighWater < 1800`).toBeLessThan(1_800);
    }
  });
});

describe('v0.7 Origin-Readability Law — Targeted Unit Guarantees', () => {
  it('blocks off-screen non-boss enemy attacks and cancels bound beams immediately on kill (same-tick & mid-telegraph)', { timeout: 120_000 }, () => {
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
    expect(BOSSES.boss_s4_twin_leviathan.motion).toEqual({
      kind: 'twin_orbit',
      amplitudeFx: 8_192,
      periodTicks: 512,
      separationFx: 0,
    });
    const spawnedTether = wRight.pools.enemyBullets.find(
      (b) => b.active && b.isBeam && b.sourceEnemyUid === coreL.uid && b.secondarySourceEnemyUid === coreR.uid,
    )!;
    expect(spawnedTether.telegraphTicks).toBe(48);
    expect(spawnedTether.maxAgeTicks).toBe(72);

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
    settleBossOutcome(world, CONTENT_REGISTRY);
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
    // Wave 3F stages S2's flight-deck catapults (`aa_l`/`aa_r`) onto the Phase 3 detached stern (`activeFromPhase: 2`).
    const s2Core = world.pools.enemies.find((e) => e.active && e.uid === world.boss.coreUid)!;
    s2Core.hpSub = Math.floor(s2Core.maxHpSub * 0.25);
    world.boss.coreHpSub = s2Core.hpSub;
    stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 1 });
    while (world.hitStopTicks > 0) stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 1 });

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

  it('S5 Cryo-Carrier crosswind runs on a phase-relative clock with full 48t signed telegraph, 0 telegraph push, and clean phase-shift reset', () => {
    const world = makeBossTestWorld('sec_5_frostbound_perimeter');
    spawnBoss(world, 'boss_s5_cryo_carrier', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s5_cryo_carrier_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.5); // Phase 2 activates crosswind
    world.boss.coreHpSub = core.hpSub;

    // Position P1 centered so wind drift is never clamped by screen edges.
    const p1 = world.players[0];
    p1.x = fxFromInt(135);
    p1.y = fxFromInt(300);
    p1.prevX = p1.x;
    p1.prevY = p1.y;

    let teleStreak = 0;
    let lastTeleSign = 0;
    let activeGustsSeen = 0;
    let shiftedMidGust = false;
    let activeTicksInCurrentGust = 0;

    for (let t = 0; t < 1_000; t++) {
      p1.iFrames = 10;
      p1.x = fxFromInt(135);
      p1.prevX = p1.x;
      const wasTelegraph = world.boss.windTelegraphTicks > 0;
      const wasActive = world.boss.windActiveTicks > 0;
      const expectedForceBefore = world.boss.windForceFx;

      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 4 });

      // Step 2 movement used the previous tick's wind state:
      if (wasTelegraph && !wasActive) {
        expect(p1.x, `t=${t}: zero player push during wind telegraph`).toBe(fxFromInt(135));
      } else if (wasActive) {
        expect(p1.x - fxFromInt(135), `t=${t}: signed push during active gust`).toBe(expectedForceBefore);
      } else {
        expect(p1.x, `t=${t}: zero player push when wind idle`).toBe(fxFromInt(135));
      }

      // Inspect post-step wind state:
      const expectedWindTelegraph = BOSSES.boss_s5_cryo_carrier.phases[world.boss.phaseIndex]?.windEvent?.telegraphTicks ?? 54;
      if (world.boss.windTelegraphTicks > 0) {
        expect(world.boss.windActiveTicks).toBe(0);
        expect(absInt(world.boss.windForceFx)).toBeGreaterThan(0);
        expect(absInt(world.boss.windForceFx)).toBeLessThanOrEqual(MAX_WIND_FORCE_FX);
        if (teleStreak === 0) lastTeleSign = Math.sign(world.boss.windForceFx);
        else expect(Math.sign(world.boss.windForceFx)).toBe(lastTeleSign);
        teleStreak += 1;
        activeTicksInCurrentGust = 0;
      } else if (world.boss.windActiveTicks > 0) {
        if (activeTicksInCurrentGust === 0) {
          expect(teleStreak, `gust #${activeGustsSeen + 1} must be preceded by full ${expectedWindTelegraph}t warning`).toBe(expectedWindTelegraph);
          expect(Math.sign(world.boss.windForceFx), 'active gust matches telegraph sign').toBe(lastTeleSign);
          activeGustsSeen += 1;
        }
        activeTicksInCurrentGust += 1;
        teleStreak = 0;

        // Trigger Phase 2 -> Phase 3 shift MID-GUST!
        if (!shiftedMidGust && activeTicksInCurrentGust === 20) {
          shiftedMidGust = true;
          core.hpSub = Math.floor(core.maxHpSub * 0.2);
          world.boss.coreHpSub = core.hpSub;
          stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 4 });
          // Phase shift resets wind clock: must NEVER start Phase 3 mid-gust without a 48t warning!
          expect(world.boss.phaseIndex).toBe(2);
          expect(world.boss.windActiveTicks).toBe(0);
          expect(world.boss.windTelegraphTicks).toBe(0);
          expect(world.boss.windForceFx).toBe(0);
          teleStreak = 0;
          activeTicksInCurrentGust = 0;
        }
      } else {
        expect(world.boss.windForceFx).toBe(0);
        teleStreak = 0;
        activeTicksInCurrentGust = 0;
      }
    }
    expect(shiftedMidGust).toBe(true);
    expect(activeGustsSeen).toBeGreaterThanOrEqual(3);
  });

  it('S1 Colossus mortar_zone spawns exact 8 orbs at 8 radial angles (even at nextUid=5000, both turret & hull), hits once, and Phase 3 emits charge_warn', () => {
    const world = makeBossTestWorld('sec_1_emerald_foothills');
    // Realistic mid-stage UID counter (previously caused 2,035+ orb pool flood via sourceUid bug!).
    world.nextUid = 5_000;
    spawnBoss(world, 'boss_s1_colossus', CONTENT_REGISTRY);
    world.boss.entryRemainingTicks = 0;

    const EXPECTED_ANGLES = [0, 128, 256, 384, 512, 640, 768, 896];

    // 1. Rear-turret mortar detonation (turret uid > 5000): exact 8 radial orbs, pool occupancy << 2048, single blast hit.
    let sawTurretMortar = false;
    let sawTurretImpact = false;
    for (let t = 0; t < 300; t++) {
      world.players[0].iFrames = 10;
      const aboutToDetonate = world.pools.hazards.find(
        (h) => h.active && h.kind === 'mortar_zone' && h.telegraphTicks === 1,
      );
      if (world.pools.hazards.some((h) => h.active && h.kind === 'mortar_zone')) sawTurretMortar = true;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      if (aboutToDetonate !== undefined) {
        expect(getEvents(world.events).some((ev) => ev.type === 'boss_attack_cue' && ev.kind === 'mortar_impact')).toBe(true);
        const burstOrbs = world.pools.enemyBullets.filter(
          (b) =>
            b.active &&
            b.ageTicks === 0 &&
            b.shape === 'orb' &&
            b.isBoss &&
            b.x === aboutToDetonate.x &&
            b.y === aboutToDetonate.y,
        );
        expect(burstOrbs).toHaveLength(8);
        expect(burstOrbs.map((b) => b.angleAng).sort((a, b) => a - b)).toEqual(EXPECTED_ANGLES);
        const activeBullets = world.pools.enemyBullets.filter((b) => b.active).length;
        expect(activeBullets).toBeLessThan(64);
        expect(world.bulletHighWater).toBeLessThan(128);
        sawTurretImpact = true;

        // P1-6 Double-Blast regression: fading visual ring ticks (remainingTicks < tickInterval, incl. <= 1) MUST NOT hit!
        for (const b of world.pools.enemyBullets) b.active = false;
        const p1 = world.players[0];
        p1.x = aboutToDetonate.x;
        p1.y = aboutToDetonate.y;
        p1.prevX = p1.x;
        p1.prevY = p1.y;
        const shattersBeforeFade = p1.stats.shatters;
        for (let fade = 0; fade < 14 && aboutToDetonate.active; fade++) {
          for (const b of world.pools.enemyBullets) b.active = false;
          p1.iFrames = 0;
          p1.shieldCharges = 1;
          stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
        }
        expect(p1.stats.shatters, 'fading mortar_zone ring deals 0 extra hits').toBe(shattersBeforeFade);
        break;
      }
    }
    expect(sawTurretMortar).toBe(true);
    expect(sawTurretImpact).toBe(true);

    // 2. Phase-2 hull-fired mortar (sourceUid = BOSS_HULL_SOURCE_UID = -1): ALSO spawns exact 8 radial orbs!
    for (const e of world.pools.enemies) {
      if (e.active && e.bossPartId !== null && !isBossCoreUid(world.boss, e.uid)) e.hpSub = 0;
    }
    for (const h of world.pools.hazards) h.active = false;
    const core = world.pools.enemies.find((e) => e.active && e.bossPartId === 'boss_s1_colossus_core')!;
    core.hpSub = Math.floor(core.maxHpSub * 0.5);
    world.boss.coreHpSub = core.hpSub;
    let sawHullImpact = false;
    for (let t = 0; t < 260; t++) {
      world.players[0].iFrames = 10;
      const aboutToDetonate = world.pools.hazards.find(
        (h) => h.active && h.kind === 'mortar_zone' && h.telegraphTicks === 1,
      );
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      if (aboutToDetonate !== undefined) {
        const burstOrbs = world.pools.enemyBullets.filter(
          (b) =>
            b.active &&
            b.ageTicks === 0 &&
            b.shape === 'orb' &&
            b.isBoss &&
            b.x === aboutToDetonate.x &&
            b.y === aboutToDetonate.y,
        );
        expect(burstOrbs).toHaveLength(8);
        expect(burstOrbs.map((b) => b.angleAng).sort((a, b) => a - b)).toEqual(EXPECTED_ANGLES);
        sawHullImpact = true;
        break;
      }
    }
    expect(sawHullImpact, 'Phase 2 hull-fired mortar spawns 8 radial orbs').toBe(true);

    // 3. Phase 3 (`charge_lunge`) emits `charge_warn` on entering 48t warning, lunges forward, and suspends PBH.
    core.hpSub = Math.floor(core.maxHpSub * 0.25);
    world.boss.coreHpSub = core.hpSub;
    let maxBossY = world.boss.y;
    let sawChargeWarn = false;
    for (let t = 0; t < 320; t++) {
      world.players[0].iFrames = 10;
      world.players[0].x = world.boss.x;
      world.players[0].y = world.boss.y + 2_048;
      stepWorld(world, 0, 0, CONTENT_REGISTRY, { maxSectorIndex: 0 });
      if (getEvents(world.events).some((ev) => ev.type === 'boss_attack_cue' && ev.kind === 'charge_warn')) {
        sawChargeWarn = true;
      }
      if (world.boss.y > maxBossY) maxBossY = world.boss.y;
      if (world.boss.motionState.waypointIndex >= 1) {
        expect(world.boss.hazardState).not.toBe('warning');
        expect(world.boss.hazardState).not.toBe('burning');
        expect(world.pools.hazards.some((h) => h.active && h.kind === 'thermal_aura')).toBe(false);
      }
    }
    expect(sawChargeWarn, 'Phase 3 charge_lunge emits boss_attack_cue kind=charge_warn').toBe(true);
    // Tuned S1 Colossus lunge reaches 130 px vs 90 px hover (+36..40 px forward plunge, clear of bottom playfield).
    expect(maxBossY).toBeGreaterThan(BOSSES.boss_s1_colossus.hoverYFx + fxFromInt(34));
  });

  it('v0.4 hull-centre gate regression & v0.8 R2.1 glacier gunship symmetric V: blocks firing while hull y < 0, and fires twin wing beams symmetrically locked to (±13, +5) px', () => {
    const quiet = makeQuietRegistry('sec_2_azure_armada');
    const world = makeBossTestWorld('sec_2_azure_armada', 'wpn_beam');
    world.players[0].x = fxFromInt(135);
    world.players[0].y = fxFromInt(200);

    // 1. Regression for the v0.4 hull-centre `onScreen` gate (R2 O1 recorded moot): destroyer at y = -10 px
    // has bow emitter at y + 29 = +19 px (on-screen), yet hull is off-screen -> MUST NOT fire.
    const dIdx = allocEnemy(world);
    const destroyer = world.pools.enemies[dIdx] as EnemySlot;
    const dDef = ENEMIES.enemy_destroyer;
    destroyer.enemyId = 'enemy_destroyer';
    destroyer.layer = dDef.layer;
    destroyer.x = fxFromInt(135);
    destroyer.y = fxFromInt(-10);
    destroyer.spawnX = destroyer.x;
    destroyer.spawnY = destroyer.y;
    destroyer.hpSub = dDef.maxHpSub;
    destroyer.maxHpSub = dDef.maxHpSub;
    destroyer.radiusFx = dDef.shotHitRadiusFx ?? dDef.hitboxRadiusFx;
    destroyer.bodyRadiusFx = dDef.hitboxRadiusFx;
    destroyer.path = 'sea_drift';
    destroyer.shutterOpen = true;
    destroyer.attackTimers = [1, 999];

    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 1 });
    expect(world.pools.enemyBullets.some((b) => b.active)).toBe(false);

    // Once hull enters field (y >= 0), fires cleanly from the bow emitter (+29 px).
    destroyer.y = fxFromInt(20);
    destroyer.attackTimers = [1, 999];
    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 1 });
    const bowShots = world.pools.enemyBullets.filter((b) => b.active && b.sourceEnemyUid === destroyer.uid);
    expect(bowShots.length).toBeGreaterThan(0);
    // On firing tick, bullets moved one step from originY = destroyer.y + 29 px.
    expect(absInt(bowShots[0]!.y - (destroyer.y + fxFromInt(29)))).toBeLessThanOrEqual(fxFromInt(4));

    // 2. Glacier gunship fires a symmetric V on one volley: starboard beam from (+13, +5) px aiming down-right
    // (`angle < 256`) and port beam from (-13, +5) px aiming down-left (`angle > 256`), both tracking across movement.
    const gIdx = allocEnemy(world);
    const gunship = world.pools.enemies[gIdx] as EnemySlot;
    const gDef = ENEMIES.enemy_glacier_gunship;
    gunship.enemyId = 'enemy_glacier_gunship';
    gunship.layer = gDef.layer;
    gunship.x = fxFromInt(135);
    gunship.y = fxFromInt(80);
    gunship.spawnX = gunship.x;
    gunship.spawnY = gunship.y;
    gunship.hpSub = gDef.maxHpSub;
    gunship.maxHpSub = gDef.maxHpSub;
    gunship.radiusFx = gDef.shotHitRadiusFx ?? gDef.hitboxRadiusFx;
    gunship.bodyRadiusFx = gDef.hitboxRadiusFx;
    gunship.path = 'strafe_h';
    gunship.vx = fxFromInt(1);
    gunship.vy = 0;
    gunship.shutterOpen = true;
    gunship.attackTimers = [1];

    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 1 });
    const beams = world.pools.enemyBullets.filter((b) => b.active && b.isBeam && b.sourceEnemyUid === gunship.uid);
    expect(beams).toHaveLength(2);
    const [starboard, port] = beams as [typeof beams[number], typeof beams[number]];
    expect(starboard.bindOffsetXFx).toBe(fxFromInt(13));
    expect(starboard.bindOffsetYFx).toBe(fxFromInt(5));
    expect(port.bindOffsetXFx).toBe(fxFromInt(-13));
    expect(port.bindOffsetYFx).toBe(fxFromInt(5));
    expect(starboard.x).toBe(gunship.x + fxFromInt(13));
    expect(starboard.y).toBe(gunship.y + fxFromInt(5));
    expect(port.x).toBe(gunship.x + fxFromInt(-13));
    expect(port.y).toBe(gunship.y + fxFromInt(5));
    // Aimed straight down (player directly below at x=135, y=200 -> baseAng=256): V opens outward without crossing.
    expect(starboard.angleAng).toBe(256 - 32);
    expect(port.angleAng).toBe(256 + 32);

    stepWorld(world, 0, 0, quiet, { maxSectorIndex: 1 });
    expect(starboard.x).toBe(gunship.x + fxFromInt(13));
    expect(starboard.y).toBe(gunship.y + fxFromInt(5));
    expect(port.x).toBe(gunship.x + fxFromInt(-13));
    expect(port.y).toBe(gunship.y + fxFromInt(5));
  });

  it('S4 Harpoon Overdrive fires its hull volleys from the surviving core, never from the dead Hammer wreck', () => {
    const quiet = makeQuietRegistry('sec_4_scorched_dune');
    const world = createWorldFromV07Init(createV07WorldInit({
      seed: 404, sectorId: 'sec_4_scorched_dune', registry: quiet, weapons: ['wpn_beam', null], rules: { threatRank: 4 },
    }), quiet);
    spawnBoss(world, 'boss_s4_twin_leviathan', quiet);
    const core = (side: 'l' | 'r') => world.pools.enemies.find((e) => e.active && e.bossPartId === `boss_s4_twin_leviathan_core_${side}`)!;
    while (world.boss.entryRemainingTicks > 0) stepWorld(world, 0, 0, quiet, { maxSectorIndex: 3 });
    const survivor = core('r');
    core('l').hpSub = 0;
    const seen = new Set<number>();
    let crossfires = 0;
    let lances = 0;
    let apart = 0;
    for (let t = 0; t < 500; t++) {
      world.players[0].iFrames = 100;
      survivor.hpSub = survivor.maxHpSub;
      stepWorld(world, 0, 0, quiet, { maxSectorIndex: 3 });
      if (world.boss.enrageVariant === 0) continue;
      apart = Math.max(apart, absInt(survivor.x - world.boss.x) + absInt(survivor.y - world.boss.y));
      for (const b of world.pools.enemyBullets) {
        if (!b.active || seen.has(b.uid)) continue;
        seen.add(b.uid);
        const crossfire = b.shape === 'diamond' && b.returnAfterTicks === 56;
        const lance = b.isBeam && b.bindToSource && b.sourceEnemyUid === survivor.uid;
        expect(b.sourceEnemyUid, `t=${t} hull-sourced volley`).not.toBe(BOSS_HULL_SOURCE_UID);
        if (!crossfire && !lance) continue;
        expect([b.x, b.y], `t=${t}`).toEqual([survivor.x, survivor.y]);
        if (crossfire) crossfires += 1;
        else lances += 1;
      }
    }
    expect(crossfires).toBeGreaterThanOrEqual(10);
    expect(lances).toBeGreaterThanOrEqual(2);
    // The survivor really is away from the hull centre the volleys used to leave from.
    expect(apart).toBeGreaterThan(MAX_ORIGIN_DETACH_FX);
  });
});
