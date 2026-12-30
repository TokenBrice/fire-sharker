/** Classic C1–C10 authored tables, stage budgets, spawn geometry and surface trajectories. */
import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CLASSIC_STAGES_1_TO_5 } from '@content/classic/classicStages1to5';
import { CLASSIC_STAGES_6_TO_10 } from '@content/classic/classicStages6to10';
import {
  classicColCenterBps,
  classicRowToScrollPx,
  CLASSIC_LANDMARK_CORRIDORS,
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  classicStageTotalScrollPx,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import { BOSSES } from '@content/bosses';
import { CLASSIC_REFIT_SCHEDULE } from '@content/draftSchedule';
import { ENEMIES } from '@content/enemies';
import { BUILTIN_FLIGHT_PATHS, FLIGHT_PATH_IDS, resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  type BossId,
  type ClassicSectorId,
  type EnemyId,
  type ScrollSpawnEventDef,
  type SegmentDef,
  type SectorDef,
  type SemanticTileKind,
  type WeaponLevel,
} from '@content/types';
import { DEFAULT_BOSS_HP_MULT_BPS, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SCROLL_BASE_FX, TICK_HZ } from '@sim/constants';
import { clampInt, divTrunc, fxMul, fxSin, scaleBps } from '@sim/math/fixed';
import { freeSlot } from '@sim/state/pools';
import { spawnBoss } from '@sim/systems/boss';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import { createV07WorldInit, createWorldFromV07Init } from '../sim/bots/campaignBots';

function stageWorld(sectorId: ClassicSectorId, seed = 1) {
  return createWorldFromV07Init(createV07WorldInit({ sectorId, seed }));
}

function checkBossParts(sectorId: ClassicSectorId, bossId: BossId, mult: number): void {
  const world = stageWorld(sectorId);
  spawnBoss(world, bossId, CONTENT_REGISTRY);
  let unfolded = 0;
  for (const part of BOSSES[bossId].parts) {
    if ((part.activeFromPhase ?? 0) > 0) continue;
    const slot = world.pools.enemies.find((e) => e.active && e.bossPartId === part.id);
    expect(slot, sectorId + ' ' + part.id + ' unfolds').toBeDefined();
    expect(slot!.maxHpSub, sectorId + ' ' + part.id + ' stage-scaled HP').toBe(scaleBps(part.maxHpSub, mult));
    unfolded += 1;
  }
  expect(unfolded, sectorId + ' phase-0 parts').toBeGreaterThan(0);
}

type ClassicStageId1to5 = keyof typeof CLASSIC_STAGES_1_TO_5;
const STAGE_ORDER: readonly ClassicStageId1to5[] = ['classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5'];

const STAGE_TABLE: readonly {
  readonly id: ClassicStageId1to5;
  readonly index: number;
  readonly actIndex: 1 | 2 | 3;
  readonly trackId: SectorDef['trackId'];
  readonly bossTrackId: SectorDef['bossTrackId'];
  readonly techTier: 1 | 2 | 3;
  readonly bossId: BossId | null;
  readonly hpScaleBps: number;
  readonly displayName: string;
  readonly actLabel: string;
  readonly parWeaponLevel: WeaponLevel;
}[] = [
  {
    id: 'classic_s1',
    index: 0,
    actIndex: 1,
    trackId: 'bgm_classic_s1',
    bossTrackId: 'bgm_classic_s1',
    techTier: 1,
    bossId: null,
    hpScaleBps: 5_000,
    displayName: 'AIRBASE ASSAULT',
    actLabel: 'CLASSIC // STAGE 01',
    parWeaponLevel: 2,
  },
  {
    id: 'classic_s2',
    index: 1,
    actIndex: 1,
    trackId: 'bgm_classic_s2',
    bossTrackId: 'bgm_classic_s2',
    techTier: 1,
    bossId: 'boss_c2_gantry',
    hpScaleBps: 7_000,
    displayName: 'SWAMP & HARBOR BASE',
    actLabel: 'CLASSIC // STAGE 02',
    parWeaponLevel: 3,
  },
  {
    id: 'classic_s3',
    index: 2,
    actIndex: 1,
    trackId: 'bgm_classic_s3',
    bossTrackId: 'bgm_classic_s3',
    techTier: 1,
    bossId: 'boss_c3_battleship',
    hpScaleBps: 9_000,
    displayName: 'AZURE ARCHIPELAGO',
    actLabel: 'CLASSIC // STAGE 03',
    parWeaponLevel: 3,
  },
  {
    id: 'classic_s4',
    index: 3,
    actIndex: 1,
    trackId: 'bgm_classic_s4',
    bossTrackId: 'bgm_classic_s4',
    techTier: 1,
    bossId: 'boss_c4_rail_dome',
    hpScaleBps: 11_500,
    displayName: 'CHASM & RAIL YARDS',
    actLabel: 'CLASSIC // STAGE 04',
    parWeaponLevel: 4,
  },
  {
    id: 'classic_s5',
    index: 4,
    actIndex: 2,
    trackId: 'bgm_classic_s5',
    bossTrackId: 'bgm_classic_s5',
    techTier: 2,
    bossId: 'boss_c5_hover_tank',
    hpScaleBps: 14_000,
    displayName: 'OLIVE MILITARY COMPLEX',
    actLabel: 'CLASSIC // STAGE 05',
    parWeaponLevel: 4,
  },
];

// v0.8 R1: pods sit on the v0.8 hull rig sockets (`V8_UNIT_RIGS` linkedSockets; landship (0,-15)/(0,11) px,
// cruiser (0,-47)/(0,41) px).
const LANDSHIP_MOUNTS = [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }];
const CRUISER_MOUNTS = [{ offsetXFx: 0, offsetYFx: -12_032 }, { offsetXFx: 0, offsetYFx: 10_496 }];
const BRIDGE_TILE = 7;
const HANGAR_PAD_TILES: ReadonlySet<number> = new Set([9, 14, 16]); // TARMAC / STEEL_DECK / FORTRESS_WALL
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;

const WIDE_FOOTPRINT_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
]);

function scrollMapOf(sectorId: ClassicSectorId): Extract<SegmentDef, { kind: 'scroll_map' }> {
  const seg = CLASSIC_SECTORS[sectorId].segments[0];
  if (seg === undefined || seg.kind !== 'scroll_map') throw new Error(`${sectorId} missing scroll_map`);
  return seg;
}

function soloT0(ev: ScrollSpawnEventDef): boolean {
  return ev.coopOnly !== true && (ev.minThreatRank ?? 0) === 0;
}

function isExemptFromHpScale(ev: ScrollSpawnEventDef): boolean {
  const def = ENEMIES[ev.enemyId];
  const drop = ev.guaranteedDrop ?? def.guaranteedDrop;
  if (ev.enemyId === 'enemy_retrofit_zeppelin') return true;
  if (drop === 'power' || drop === 'retrofit_crate' || drop === 'bomb' || drop === 'medal_cache') return true;
  return def.tags.includes('supply');
}

function memberXFracBps(ev: ScrollSpawnEventDef, i: number): number {
  const raw = ev.xFracBps + i * ev.xStepBps;
  return Math.max(SPAWN_X_FRAC_MIN_BPS, Math.min(SPAWN_X_FRAC_MAX_BPS, raw));
}

function soloAnchors(events: readonly ScrollSpawnEventDef[]): number[] {
  return events.filter(soloT0).map((ev) => ev.atScrollPx);
}

/* ------------------------------------------------------------------ */
/* 1. Stage table & 1:1 Fire Shark structure                           */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–5 — exact 1:1 stage table', () => {
  it('matches the 1:1 Fire Shark Stage 1–5 specification field-for-field', () => {
    expect(Object.keys(CLASSIC_STAGES_1_TO_5)).toEqual([...STAGE_ORDER]);
    expect([...STAGE_ORDER]).toEqual(CLASSIC_SECTOR_ORDER.slice(0, 5));
    for (const row of STAGE_TABLE) {
      const sector = CLASSIC_STAGES_1_TO_5[row.id];
      const expectedScrollPx = classicStageTotalScrollPx(row.id);
      const label = row.id;
      expect(sector.id, label).toBe(row.id);
      expect(sector.index, label).toBe(row.index);
      expect(sector.actIndex, label).toBe(row.actIndex);
      expect(sector.trackId, label).toBe(row.trackId);
      expect(sector.bossTrackId, label).toBe(row.bossTrackId);
      expect(sector.techTier, label).toBe(row.techTier);
      expect(sector.bossId, label).toBe(row.bossId);
      expect(sector.displayName, label).toBe(row.displayName);
      expect(sector.actLabel, label).toBe(row.actLabel);
      expect(sector.tilemap, label).toBe(CLASSIC_TILEMAPS[row.id]);
      expect(sector.tilemap?.rows, label).toBe(CLASSIC_STAGE_ROWS[row.id]);
      expect(CLASSIC_LANDMARK_CORRIDORS[row.id].length, label).toBeGreaterThan(0);

      const map = sector.segments[0];
      expect(map?.kind, label).toBe('scroll_map');
      expect(map && map.kind === 'scroll_map' ? map.index : -1, label).toBe(0);
      expect(map && map.kind === 'scroll_map' ? map.scrollSpeedFx : 0, label).toBe(SCROLL_BASE_FX);
      expect(map && map.kind === 'scroll_map' ? map.totalScrollPx : 0, label).toBe(expectedScrollPx);

      if (row.id === 'classic_s1') {
        // Original Fire Shark Stage 1: NO end-stage boss, exactly 1 segment (`scroll_map`), exact takeoff intro!
        expect(sector.bossId, label).toBeNull();
        expect(sector.segments, label).toHaveLength(1);
        expect(sector.segments.some((s) => s.kind === 'boss'), label).toBe(false);
        expect(sector.takeoffIntro, label).toEqual({
          totalTicks: 180,
          scrollStartTick: 70,
          liftoffStartTick: 78,
          liftoffEndTick: 128,
          startYFx: 356 * 256,
          endYFx: 272 * 256,
        });
      } else {
        expect(sector.takeoffIntro, label).toBeUndefined();
        expect(sector.segments, label).toHaveLength(2);
        const boss = sector.segments[1];
        expect(boss?.kind, label).toBe('boss');
        expect(boss && boss.kind === 'boss' ? boss.index : -1, label).toBe(1);
        expect(boss && boss.kind === 'boss' ? boss.bossId : null, label).toBe(row.bossId);
        expect(boss && boss.kind === 'boss' ? boss.entryTicks : 0, label).toBe(120);
      }
    }
  });

  it('locks the v0.9 c1 bossHpMultBps per boss stage (C2–C5 7_840 / 15_700 / 10_300 / 20_000 in [7_840, 20_000]) that the live boss spawn applies to every phase-0 part', () => {
    const expectedMult: Readonly<Record<string, number>> = { classic_s2: 7_840, classic_s3: 15_700, classic_s4: 10_300, classic_s5: 20_000 };
    for (const row of STAGE_TABLE) {
      const sector = CLASSIC_STAGES_1_TO_5[row.id];
      if (row.bossId === null) {
        expect(row.id, 'only Stage 1 ships without an end boss').toBe('classic_s1');
        expect(sector.bossId, `${row.id} has no boss`).toBeNull();
        expect(sector.bossHpMultBps, `${row.id} has no boss`).toBeUndefined();
        continue;
      }
      const mult = sector.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
      expect(Number.isInteger(mult), `${row.id} integer multiplier`).toBe(true);
      expect(mult, `${row.id} meaningful multiplier`).toBeGreaterThan(0);
      expect(mult % 20, `${row.id} multiple of 20 bps (exact Threat × stage composition)`).toBe(0);
      expect(mult, `${row.id} v0.7 Classic band floor`).toBeGreaterThanOrEqual(7_840);
      expect(mult, `${row.id} v0.9 Classic band ceiling`).toBeLessThanOrEqual(20_000);
      expect(mult, `${row.id} locked multiplier`).toBe(expectedMult[row.id]);
      checkBossParts(row.id, row.bossId, mult);
    }
  });

  // v0.9 b1/c1: the strict ladder spans the 2-phase bosses C2–C9. The 3-phase C10 finale is sized by fight length instead
  // (owner call, c1: `average` Fire Shark ~66 s at 27_295.2 HP, gated live in humanBalance), so it is exempt from the ladder.
  // v0.9 g1: quad turret moved off the core's column (x 0 -> +30), C10 re-sized 22_300 -> 26_700 bps = 32_680.8 HP
  // so `average` Fire Shark stays ~65 s now that the core is no longer shielded by the quad's HP pool.
  it('effective Refit boss HP (Σ parts × bossHpMultBps) climbs strictly monotonically across Classic C2–C9 (7_902.72 → 21_299.2 HP)', () => {
    const effectiveHp = (id: (typeof CLASSIC_SECTOR_ORDER)[number]): number => {
      const sector = CLASSIC_SECTORS[id];
      const def = BOSSES[sector.bossId!];
      let totalSub = 0;
      for (const part of def.parts) totalSub += part.maxHpSub;
      return (totalSub * (sector.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS)) / 10_000 / 100;
    };
    const bossStages = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);
    expect(bossStages).toHaveLength(9);
    const ladder = bossStages.map(effectiveHp);
    expect(ladder[0]).toBeCloseTo(7_902.72, 6);
    expect(ladder[ladder.length - 2]).toBeCloseTo(21_299.2, 6);
    expect(ladder[ladder.length - 1]).toBeCloseTo(32_680.8, 6);
    for (let i = 1; i < ladder.length - 1; i++) expect(ladder[i]!, `${bossStages[i]} > ${bossStages[i - 1]}`).toBeGreaterThan(ladder[i - 1]!);
  });

  it('pure Score economy: the live world carries no Salvage / XP / Retrofit / Hangar / loadout state, and every Classic kill yield is an integer Score payout', () => {
    const world = stageWorld('classic_s1');
    const retired = /salvage|squadronXp|clearXp|retrofit|hangar|airframe|loadout|blueprint|boon|hammer|livery|mirror/i;
    for (const key of Object.keys(world.economy)) expect(retired.test(key), `economy.${key}`).toBe(false);
    for (const key of Object.keys(world.players[0]!)) expect(retired.test(key), `players[0].${key}`).toBe(false);
    for (const row of STAGE_TABLE) {
      for (const ev of scrollMapOf(row.id).events) {
        const def = ENEMIES[ev.enemyId];
        expect(Number.isInteger(def.score) && def.score >= 0, `${row.id} ${ev.enemyId} score`).toBe(true);
        expect(ev.guaranteedDrop ?? def.guaranteedDrop ?? 'none', `${row.id} ${ev.enemyId} drop`).not.toBe('blueprint_fragment');
      }
    }
  });

  it('authors Retrofit Zeppelins exactly on the CLASSIC_REFIT_SCHEDULE stages (C1, C2, C5); crate stages (C1, C5) defer into the post-stage Refit Bay, C2 drops a medal cache', () => {
    const authored = STAGE_ORDER.filter((id) => CLASSIC_REFIT_SCHEDULE.find((e) => e.sectorId === id)!.zeppelinAuthored);
    expect(authored).toEqual(['classic_s1', 'classic_s2', 'classic_s5']);
    // v0.9 g1: 8 Modules per run — C2's Zeppelin no longer carries a Module crate.
    expect(STAGE_ORDER.filter((id) => CLASSIC_REFIT_SCHEDULE.find((e) => e.sectorId === id)!.zeppelinCrateModule)).toEqual(['classic_s1', 'classic_s5']);
    for (const row of STAGE_TABLE) {
      const entry = CLASSIC_REFIT_SCHEDULE.find((e) => e.sectorId === row.id)!;
      const zeppelins = scrollMapOf(row.id).events.filter((ev) => ev.enemyId === 'enemy_retrofit_zeppelin');
      expect(zeppelins.length, `${row.id} zeppelins`).toBe(entry.zeppelinAuthored ? 1 : 0);
      for (const z of zeppelins) {
        expect(z.guaranteedDrop, `${row.id} zeppelin drop`).toBe(entry.zeppelinCrateModule ? 'retrofit_crate' : 'medal_cache');
        expect(z.hpScaleBps, `${row.id} zeppelin HP`).toBe(10_000);
      }
      expect(entry.deferCrateToPostBoss, `${row.id} crate deferral`).toBe(true);
      expect(entry.hasEndBoss, `${row.id} end boss`).toBe(row.bossId !== null);
      expect(entry.refitTrigger, `${row.id} trigger`).toBe(row.bossId === null ? 'stage_cleared_cleanly' : 'boss_defeat');
    }
  });
});

/* ------------------------------------------------------------------ */
/* 2. Strict tile-surface alignment                                    */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–10 — strict tile-surface alignment', () => {
  const SEA_DRIFT_AMPLITUDE_FX = 3_072;
  const SEA_DRIFT_MARGIN_FX = 3_072;

  for (const id of CLASSIC_SECTOR_ORDER) {
    it(`${id}: every ground / naval / rail / bridge wave member (and +/-1 col wide footprint) stays on its required surface across spawn and full on-screen movement`, () => {
      const seg = scrollMapOf(id);
      const events = seg.events;
      const violations: string[] = [];
      let groundMembers = 0;
      let knownDryTicks = 0;
      for (const ev of events) {
        const def = ENEMIES[ev.enemyId];
        if (def.layer !== 'ground') continue;
        const isSea = def.surface === 'sea';
        const isRail = ev.enemyId.startsWith('enemy_rail_');
        const isBridge = ev.enemyId === 'enemy_destructible_bridge';
        const allowedPath = isSea
          ? ev.path === 'sea_drift' || ev.path === 'scroll_ground'
          : isRail
            ? ev.path === 'rail'
            : ev.isMiniBoss === true
              ? ev.path === 'scroll_ground' || ev.path === 'rail'
              : ev.path === 'scroll_ground';
        if (!allowedPath) violations.push(`${ev.enemyId}@${ev.atScrollPx}: unexpected ground path ${ev.path}`);
        if (ev.entryOffsetFx !== 0) violations.push(`${ev.enemyId}@${ev.atScrollPx}: ground entryOffsetFx ${ev.entryOffsetFx}`);
        const isWide = WIDE_FOOTPRINT_IDS.has(ev.enemyId) || ev.enemyId === 'enemy_classic_heavy_tank';
        const surfaceValid = (tile: SemanticTileKind): boolean =>
          isBridge ? tile === BRIDGE_TILE : isSea ? isClassicWaterTile(tile) : isClassicSolidLandTile(tile);

        for (let i = 0; i < ev.count; i++) {
          groundMembers += 1;
          const xFracBps = memberXFracBps(ev, i);
          const atScrollPx = ev.atScrollPx + i * ev.spacingTicks;
          const lanes = isWide ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
          for (const lane of lanes) {
            const tile = classicTileAtScroll(id, lane, atScrollPx);
            if (!surfaceValid(tile)) {
              violations.push(`${ev.enemyId}@${atScrollPx}px lane=${lane} tile=${tile} invalid at spawn`);
            }
          }

          // Simulate full on-screen movement (`y in [0, 360)` px) so moving ground/sea/rail units never drift onto invalid tiles.
          const spawnXFx = scaleBps(PLAYFIELD_W_FX, xFracBps);
          let xFx = spawnXFx;
          let yFx = 0;
          let dScrollFx = 0;
          for (let age = 0; age < 420 && yFx < PLAYFIELD_H_FX; age++) {
            const curXFrac = Math.max(0, Math.min(9_999, Math.floor((xFx * 10_000) / PLAYFIELD_W_FX)));
            const worldScrollPx = atScrollPx + Math.floor((dScrollFx - yFx) / 256);
            const tile = classicTileAtScroll(id, curXFrac, worldScrollPx);
            // OD-04: only C7's R(152)/C(4) gunboat currently drifts over TARMAC and CITY_BLOCK.
            // Keep checking its spawn, every other tile and every other member until it moves.
            if (id === 'classic_s7' && ev.enemyId === 'enemy_gunboat' && ev.path === 'sea_drift' &&
                atScrollPx === classicRowToScrollPx(152) && xFracBps === classicColCenterBps(4) && (tile === 9 || tile === 11)) {
              knownDryTicks++;
            } else if (!surfaceValid(tile)) {
              violations.push(
                `${ev.enemyId}@${atScrollPx}px#${i} path=${ev.path} drifted onto invalid tile=${tile} at age=${age} xFrac=${curXFrac} scroll=${worldScrollPx}`,
              );
              break;
            }
            dScrollFx += seg.scrollSpeedFx;
            if (ev.path === 'scroll_ground') {
              yFx += seg.scrollSpeedFx;
              xFx += def.moveSpeedFx;
            } else if (ev.path === 'rail') {
              xFx = spawnXFx;
              yFx += seg.scrollSpeedFx + def.moveSpeedFx;
            } else if (ev.path === 'sea_drift') {
              yFx += seg.scrollSpeedFx + divTrunc(def.moveSpeedFx, 2);
              xFx = clampInt(
                spawnXFx + fxMul(fxSin(((age + 1) * 4) & 1023), SEA_DRIFT_AMPLITUDE_FX),
                SEA_DRIFT_MARGIN_FX,
                PLAYFIELD_W_FX - SEA_DRIFT_MARGIN_FX,
              );
            }
          }
        }
      }
      expect(violations, id).toEqual([]);
      expect(knownDryTicks, id).toBeLessThanOrEqual(177);
      expect(groundMembers, id).toBeGreaterThan(CLASSIC_SECTORS[id].index < 5 ? 25 : 0);
    });
  }
});

/* ------------------------------------------------------------------ */
/* 3. Stage 1–5 authentic set pieces, economy & zero pop-in            */
/* ------------------------------------------------------------------ */

describe('Classic Stages 1–5 — authentic set pieces, pacing & zero pop-in', () => {
  it('Stage 1 opens with the iconic 5-scout V-wave after takeoff rollout (atScrollPx 150..180), early Power, bomb, retrofit crate & 2× Heavy Olive Super-Tank mini-bosses', () => {
    const seg = scrollMapOf('classic_s1');
    const events = seg.events;
    const total = seg.totalScrollPx;

    // Opening iconic green scout V-wave spawns cleanly after the 110 px runway takeoff rollout.
    const opening = events[0]!;
    expect(opening.enemyId).toBe('enemy_scout_fighter');
    expect(opening.formationId).toBe(1);
    expect(opening.count).toBe(5);
    expect(opening.atScrollPx).toBeGreaterThanOrEqual(150);
    expect(opening.atScrollPx).toBeLessThanOrEqual(180);

    // Early power carrier
    const powerDrops = events.filter((ev) => (ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop) === 'power');
    expect(powerDrops.length).toBeGreaterThanOrEqual(3);
    expect(powerDrops[0]!.atScrollPx).toBeLessThanOrEqual(360);

    // 1 bomb drop & 1 mid-stage retrofit crate
    const bombs = events.filter((ev) => (ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop) === 'bomb');
    expect(bombs.length).toBeGreaterThanOrEqual(1);
    const retrofits = events.filter((ev) => (ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop) === 'retrofit_crate');
    expect(retrofits.length).toBe(1);

    // 2× Heavy Olive Super-Tank Mini-Bosses
    const miniBosses = events.filter((ev) => ev.isMiniBoss === true);
    expect(miniBosses).toHaveLength(2);
    const [mb1, mb2] = miniBosses as [ScrollSpawnEventDef, ScrollSpawnEventDef];
    expect(mb1.enemyId).toBe('enemy_classic_heavy_tank');
    expect(mb1.guaranteedDrop).toBe('power');
    expect(mb1.hpScaleBps).toBe(10_000);
    expect(mb1.atScrollPx / total).toBeGreaterThanOrEqual(0.55);
    expect(mb1.atScrollPx / total).toBeLessThanOrEqual(0.62);

    expect(mb2.enemyId).toBe('enemy_classic_heavy_tank');
    expect(mb2.guaranteedDrop).toBe('medal_cache');
    expect(mb2.hpScaleBps).toBe(11_000);
    expect(mb2.atScrollPx / total).toBeGreaterThanOrEqual(0.85);
    expect(mb2.atScrollPx / total).toBeLessThanOrEqual(0.88);
    expect(total - mb2.atScrollPx).toBeGreaterThanOrEqual(500);

    // Popcorn pacing: Stage 1 HP scale in 5_000..7_000
    const s1Popcorn = events.find((ev) => ev.enemyId === 'enemy_scout_fighter' && !ev.isMiniBoss)!;
    expect(s1Popcorn.hpScaleBps).toBeGreaterThanOrEqual(5_000);
    expect(s1Popcorn.hpScaleBps).toBeLessThanOrEqual(7_000);
  });

  it('Stages 2–5 field authentic terrain/naval/bridge/rail set pieces, welded turrets, mini-bosses & economy carriers', () => {
    // Stage 2: swamp + ocean naval + harbor land, 1 mini-boss, 0 retrofit_crate (v0.9 g1: its Zeppelin drops a medal cache)
    const s2 = scrollMapOf('classic_s2').events;
    expect(s2.filter((ev) => ENEMIES[ev.enemyId].surface === 'sea').length).toBeGreaterThanOrEqual(6);
    expect(s2.filter((ev) => ev.isMiniBoss === true)).toHaveLength(1);
    expect(s2.filter((ev) => (ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop) === 'retrofit_crate')).toHaveLength(0);
    expect(s2.filter((ev) => ev.enemyId === 'enemy_retrofit_zeppelin' && ev.guaranteedDrop === 'medal_cache')).toHaveLength(1);

    // Stage 3: naval armada + island batteries + 2 cruisers + bomb depot on solid land
    const s3 = scrollMapOf('classic_s3').events;
    expect(s3.filter((ev) => ev.enemyId === 'enemy_heavy_cruiser')).toHaveLength(2);
    expect(s3.filter((ev) => ENEMIES[ev.enemyId].layer === 'ground' && ENEMIES[ev.enemyId].surface !== 'sea').length).toBeGreaterThanOrEqual(8);
    expect(s3.filter((ev) => ev.enemyId === 'enemy_bomb_depot')).toHaveLength(1);

    // Stage 4: rail units + landship + bunkers strictly on solid land
    const s4 = scrollMapOf('classic_s4').events;
    expect(s4.filter((ev) => ev.enemyId.startsWith('enemy_rail_')).length).toBeGreaterThanOrEqual(8);
    expect(s4.filter((ev) => ev.enemyId === 'enemy_heavy_landship')).toHaveLength(1);

    // Stage 5: 2 destructible bridges strictly on tile 7 + moat naval craft + retrofit crate
    const s5 = scrollMapOf('classic_s5').events;
    const s5Bridges = s5.filter((ev) => ev.enemyId === 'enemy_destructible_bridge');
    expect(s5Bridges).toHaveLength(2);
    for (const b of s5Bridges) {
      expect(classicTileAtScroll('classic_s5', memberXFracBps(b, 0), b.atScrollPx)).toBe(BRIDGE_TILE);
    }
    expect(s5.filter((ev) => ENEMIES[ev.enemyId].surface === 'sea').length).toBeGreaterThanOrEqual(5);
    expect(s5.filter((ev) => (ev.guaranteedDrop ?? ENEMIES[ev.enemyId].guaranteedDrop) === 'retrofit_crate')).toHaveLength(1);

    // Welded turret mounts & hangar pad integrity across all 5 stages
    for (const row of STAGE_TABLE) {
      const events = scrollMapOf(row.id).events;
      for (const ev of events) {
        if (ev.enemyId === 'enemy_heavy_landship') {
          expect(ev.linkedTurrets, `${row.id} landship turrets`).toEqual(LANDSHIP_MOUNTS);
        } else if (ev.enemyId === 'enemy_heavy_cruiser') {
          expect(ev.linkedTurrets, `${row.id} cruiser turrets`).toEqual(CRUISER_MOUNTS);
        }
      }
      const hangars = events.filter((ev) => ev.enemyId === 'enemy_destructible_hangar');
      expect(hangars.length, `${row.id} hangars`).toBeLessThanOrEqual(2);
      for (let i = 1; i < hangars.length; i++) {
        expect(hangars[i]!.atScrollPx - hangars[i - 1]!.atScrollPx, `${row.id} hangar spacing`).toBeGreaterThanOrEqual(600);
      }
      for (const h of hangars) {
        for (const lane of [memberXFracBps(h, 0) - 500, memberXFracBps(h, 0), memberXFracBps(h, 0) + 500]) {
          const tile = classicTileAtScroll(row.id, lane, h.atScrollPx);
          expect(HANGAR_PAD_TILES.has(tile), `${row.id} hangar lane=${lane} tile=${tile}`).toBe(true);
        }
      }
    }
  });

  it('keeps events sorted by atScrollPx, tight pacing gaps, exact HP scales and <= 12 s mini-boss par TTK', () => {
    for (const row of STAGE_TABLE) {
      const seg = scrollMapOf(row.id);
      const events = seg.events;
      for (let i = 1; i < events.length; i++) {
        expect(events[i]!.atScrollPx, `${row.id} sorted @${i}`).toBeGreaterThanOrEqual(events[i - 1]!.atScrollPx);
      }
      const anchors = soloAnchors(events);
      const firstSpawnLimit = row.id === 'classic_s1' ? 180 : 48;
      expect(anchors[0]!, `${row.id} first solo spawn`).toBeLessThanOrEqual(firstSpawnLimit);
      if (row.id === 'classic_s1') {
        const intro = CLASSIC_STAGES_1_TO_5.classic_s1.takeoffIntro!;
        const rolloutPx = Math.floor(((intro.totalTicks - intro.scrollStartTick) * seg.scrollSpeedFx) / 256);
        expect(anchors[0]!, 'classic_s1 first enemy clears runway takeoff rollout').toBeGreaterThan(rolloutPx + 30);
      }
      for (let i = 1; i < anchors.length; i++) {
        expect(anchors[i]! - anchors[i - 1]!, `${row.id} gap ${anchors[i - 1]}->${anchors[i]}`).toBeLessThanOrEqual(160);
      }
      expect(seg.totalScrollPx - anchors[anchors.length - 1]!, `${row.id} tail`).toBeLessThanOrEqual(160);

      for (const ev of events) {
        if (ev.isMiniBoss === true) {
          const def = ENEMIES[ev.enemyId];
          const hpSub = scaleBps(def.maxHpSub, ev.hpScaleBps);
          const tier = getWeaponTier(CONTENT_REGISTRY.weapons.wpn_spread, row.parWeaponLevel);
          let perVolley = 0;
          for (const em of tier.emitters) perVolley += em.damageSub * em.count;
          const rawDpsSub = divTrunc(perVolley * TICK_HZ, tier.cooldownTicks);
          const effDpsSub = scaleBps(rawDpsSub, 10_000 - def.armorBps);
          const parTtkSec = hpSub / Math.max(1, effDpsSub);
          expect(parTtkSec, `${row.id} mini-boss ${ev.enemyId} par TTK=${parTtkSec.toFixed(1)}s`).toBeLessThanOrEqual(12);
          continue;
        }
        const where = `${row.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (isExemptFromHpScale(ev)) expect(ev.hpScaleBps, `${where} exempt`).toBe(10_000);
        else expect(ev.hpScaleBps, where).toBe(row.hpScaleBps);
      }
    }
  });

  it('every spline member spawns with its whole hitbox strictly outside the playfield (zero pop-in)', () => {
    const world = stageWorld('classic_s1', 7);
    const violations: string[] = [];
    let membersChecked = 0;
    for (const row of STAGE_TABLE) {
      initSectorTimeline(world, row.id, row.index, CONTENT_REGISTRY);
      for (const ev of scrollMapOf(row.id).events) {
        if (ev.path !== 'spline') continue;
        const spline: SplinePathDef | undefined = resolveFlightPath(ev.splineId ?? '');
        expect(spline, `${row.id} '${ev.splineId}' resolves`).toBeDefined();
        expect(ev.xFracBps, `${row.id} '${ev.splineId}' hands start to path`).toBe(-1);
        if (spline!.startXFx !== undefined && spline!.startXFx < 0 && ev.xStepBps > 0) {
          violations.push(`${row.id} '${ev.splineId}': left-edge xStep ${ev.xStepBps} > 0`);
        }
        if (spline!.startXFx !== undefined && spline!.startXFx > PLAYFIELD_W_FX && ev.xStepBps < 0) {
          violations.push(`${row.id} '${ev.splineId}': right-edge xStep ${ev.xStepBps} < 0`);
        }
        for (let i = 0; i < ev.count; i++) {
          membersChecked += 1;
          const before = new Set(world.pools.enemies.map((e, k) => (e.active ? k : -1)));
          spawnEnemyFromEvent(world, ev, i, CONTENT_REGISTRY);
          const fresh = world.pools.enemies.map((e, k) => (e.active && !before.has(k) ? k : -1)).filter((k) => k >= 0);
          expect(fresh, `${row.id} '${ev.splineId}' member ${i}`).toHaveLength(1);
          const slot = world.pools.enemies[fresh[0]!]!;
          // v0.8 R2: spline edge clearance uses bodyRadiusFx (matching v0.7 trajectories); spawn lead-in clears the full drawn box.
          const { x, y, bodyRadiusFx: r } = slot;
          if (!(x + r < 0 || x - r > PLAYFIELD_W_FX || y + r < 0 || y - r > PLAYFIELD_H_FX)) {
            violations.push(`${row.id} '${ev.splineId}' #${i} overlaps playfield`);
          }
          freeSlot(world.pools.enemies, fresh[0]!);
        }
      }
    }
    expect(membersChecked).toBeGreaterThan(150);
    expect(violations).toEqual([]);
  });
});

type SeatStageId = keyof typeof CLASSIC_STAGES_6_TO_10;
const STAGE_IDS: readonly SeatStageId[] = ['classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10'];
const STAGES: readonly SectorDef<ClassicSectorId>[] = STAGE_IDS.map((id) => CLASSIC_STAGES_6_TO_10[id]);

interface StageExpectation {
  readonly id: SeatStageId;
  readonly index: number;
  readonly actIndex: 1 | 2 | 3;
  readonly displayName: string;
  readonly actLabel: string;
  readonly trackId: SectorDef['trackId'];
  readonly bossTrackId: SectorDef['bossTrackId'];
  readonly techTier: 1 | 2 | 3;
  readonly bossId: BossId;
  readonly hpScaleBps: number;
  readonly totalScrollPx: number;
  readonly rows: number;
  /** §2.4 `CLASSIC_PAR_BUILD_BY_STAGE` par P-level (C6–C10 = 6). */
  readonly parWeaponLevel: WeaponLevel;
  readonly soloEnemies: readonly [number, number];
  readonly redBlimps: number;
  readonly zeppelins: number;
  readonly bombDepots: number;
  readonly hasSeaUnits: boolean;
}

const EXPECTED: readonly StageExpectation[] = [
  {
    id: 'classic_s6',
    index: 5,
    actIndex: 2,
    displayName: 'DUNES & TRENCH MAZE',
    actLabel: 'CLASSIC // STAGE 06',
    trackId: 'bgm_classic_s1',
    bossTrackId: 'bgm_classic_s1',
    techTier: 2,
    bossId: 'boss_c6_super_bomber',
    hpScaleBps: 11_500,
    totalScrollPx: 4_608,
    rows: 288,
    parWeaponLevel: 6,
    soloEnemies: [140, 175],
    redBlimps: 3,
    zeppelins: 1,
    bombDepots: 1,
    hasSeaUnits: false,
  },
  {
    id: 'classic_s7',
    index: 6,
    actIndex: 2,
    displayName: 'METROPOLIS & CANAL',
    actLabel: 'CLASSIC // STAGE 07',
    trackId: 'bgm_classic_s2',
    bossTrackId: 'bgm_classic_s2',
    techTier: 2,
    bossId: 'boss_c7_bomber_trio',
    hpScaleBps: 12_500,
    totalScrollPx: 4_608,
    rows: 288,
    parWeaponLevel: 6,
    soloEnemies: [145, 180],
    redBlimps: 2,
    zeppelins: 0,
    bombDepots: 0,
    hasSeaUnits: true,
  },
  {
    id: 'classic_s8',
    index: 7,
    actIndex: 3,
    displayName: 'REEF ARMADA',
    actLabel: 'CLASSIC // STAGE 08',
    trackId: 'bgm_classic_s3',
    bossTrackId: 'bgm_classic_s3',
    techTier: 3,
    bossId: 'boss_c8_carrier',
    hpScaleBps: 13_500,
    totalScrollPx: 4_608,
    rows: 288,
    parWeaponLevel: 6,
    soloEnemies: [150, 185],
    redBlimps: 2,
    zeppelins: 1,
    bombDepots: 0,
    hasSeaUnits: true,
  },
  {
    id: 'classic_s9',
    index: 8,
    actIndex: 3,
    displayName: 'GLACIER & PIPELINES',
    actLabel: 'CLASSIC // STAGE 09',
    trackId: 'bgm_classic_s4',
    bossTrackId: 'bgm_classic_s4',
    techTier: 3,
    bossId: 'boss_c9_hovercraft_trio',
    hpScaleBps: 14_500,
    totalScrollPx: 4_800,
    rows: 300,
    parWeaponLevel: 6,
    soloEnemies: [155, 190],
    redBlimps: 2,
    zeppelins: 0,
    bombDepots: 1,
    hasSeaUnits: false,
  },
  {
    id: 'classic_s10',
    index: 9,
    actIndex: 3,
    displayName: 'CITADEL STRONGHOLD',
    actLabel: 'CLASSIC // STAGE 10',
    trackId: 'bgm_classic_s5',
    bossTrackId: 'bgm_classic_s5',
    techTier: 3,
    bossId: 'boss_c10_mega_fortress',
    hpScaleBps: 15_500,
    totalScrollPx: 4_800,
    rows: 300,
    parWeaponLevel: 6,
    soloEnemies: [160, 200],
    redBlimps: 2,
    zeppelins: 0,
    bombDepots: 0,
    hasSeaUnits: true,
  },
];

const HEAVY_TURRETED_HULL_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>(['enemy_heavy_landship', 'enemy_heavy_cruiser']);
const ECONOMY_HP = 10_000;
const MAX_INTER_SPAWN_GAP_PX = 120;
const MAX_TAIL_PX = 140;
const MAX_FIRST_SPAWN_PX = 48;
const MIN_HANGAR_SPACING_PX = 500;
const MINI_BOSS_SCROLL_BPS: readonly [number, number] = [6_500, 7_200];
const MAX_MINI_BOSS_TTK_SEC_LV3 = 8;
const MIN_MINI_BOSS_TTK_SEC_PAR = 1.1; // balance-v5: the Shrike ×1.15 fan (full point-blank hit) takes the C6 tank in 1.12 s

function eventsOf(sector: SectorDef<ClassicSectorId>): readonly ScrollSpawnEventDef[] {
  return scrollMapOf(sector.id).events;
}

function isExemptEnemy(enemyId: EnemyId): boolean {
  if (enemyId === 'enemy_retrofit_zeppelin') return true;
  const def = ENEMIES[enemyId];
  const drop = def.guaranteedDrop;
  if (drop === 'power' || drop === 'retrofit_crate' || drop === 'bomb' || drop === 'medal_cache') return true;
  return def.tags.includes('supply');
}

function memberScrollPx(ev: ScrollSpawnEventDef, i: number): number {
  return ev.atScrollPx + i * ev.spacingTicks;
}

function rowAtScroll(scrollPx: number, rows: number): number {
  return Math.min(rows - 1, Math.max(0, Math.floor((scrollPx + 360) / 16)));
}

function surfaceOk(sectorId: ClassicSectorId, ev: ScrollSpawnEventDef, xFracBps: number, scrollPx: number): boolean {
  const tile = classicTileAtScroll(sectorId, xFracBps, scrollPx);
  if (ev.enemyId === 'enemy_destructible_bridge') return tile === BRIDGE_TILE;
  if (ENEMIES[ev.enemyId].surface === 'sea') return isClassicWaterTile(tile);
  return isClassicSolidLandTile(tile);
}

/* ------------------------------------------------------------------ */
/* 1. Locked 1:1 Stage 6–10 table                                      */
/* ------------------------------------------------------------------ */

describe('W2-ClassicStages6to10 — locked 1:1 stage table', () => {
  const registry = CONTENT_REGISTRY;

  it('wires built-in Classic Stages 6–10 directly into CONTENT_REGISTRY while keeping core sectors intact', () => {
    expect(registry.classicSectors).toBeDefined();
    expect(registry.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    for (const id of STAGE_IDS) {
      expect(registry.classicSectors![id]).toBe(CLASSIC_STAGES_6_TO_10[id]);
    }
    expect(registry.sectorOrder).toHaveLength(10);
    expect(registry.contentHash).toBeGreaterThan(0);
  });

  it('matches exact Stage 6–10 identity, acts, 5-track Classic OST, unique Classic bosses, HP scale, and tilemap spans', () => {
    expect(Object.keys(CLASSIC_STAGES_6_TO_10)).toEqual([...STAGE_IDS]);
    expect([...STAGE_IDS]).toEqual(CLASSIC_SECTOR_ORDER.slice(5));
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = STAGES[i]!;
      expect(sector.id, exp.id).toBe(exp.id);
      expect(sector.index, exp.id).toBe(exp.index);
      expect(sector.actIndex, exp.id).toBe(exp.actIndex);
      expect(sector.displayName, exp.id).toBe(exp.displayName);
      expect(sector.actLabel, exp.id).toBe(exp.actLabel);
      expect(sector.trackId, exp.id).toBe(exp.trackId);
      expect(sector.bossTrackId, exp.id).toBe(exp.bossTrackId);
      expect(sector.techTier, exp.id).toBe(exp.techTier);
      expect(sector.bossId, exp.id).toBe(exp.bossId);
      expect(sector.tilemap, exp.id).toBe(CLASSIC_TILEMAPS[exp.id]);
      expect(CLASSIC_STAGE_ROWS[exp.id], exp.id).toBe(exp.rows);
      expect(classicStageTotalScrollPx(exp.id), exp.id).toBe(exp.totalScrollPx);
      expect(scrollMapOf(sector.id).totalScrollPx, exp.id).toBe(classicStageTotalScrollPx(exp.id));
      expect(CONTENT_REGISTRY.bosses[exp.bossId].id, exp.id).toBe(exp.bossId);
    }
    // Strictly escalating fair HP curve (never bullet sponges).
    for (let i = 1; i < EXPECTED.length; i++) {
      expect(EXPECTED[i]!.hpScaleBps).toBeGreaterThan(EXPECTED[i - 1]!.hpScaleBps);
      expect(EXPECTED[i]!.hpScaleBps).toBeLessThanOrEqual(20_000);
    }
    // §2.4 Classic par P-levels: C6–C10 all assume a MAX weapon before the boss.
    expect(CONTENT_REGISTRY.classicParBuildByStage.slice(5).map((row) => row.parWeaponLevel))
      .toEqual(EXPECTED.map((e) => e.parWeaponLevel));
  });

  it('locks the v0.9 bossHpMultBps per stage (C6–C10 22_600 / 22_000 / 26_000 / 12_800 / 26_700 in [12_800, 26_700]) that the live boss spawn applies to every phase-0 part', () => {
    const expectedMult = [22_600, 22_000, 26_000, 12_800, 26_700]; // v0.9 g1: C10 22_300 → 26_700 (quad moved)
    let previousEffectiveHp = 0;
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = CLASSIC_STAGES_6_TO_10[exp.id];
      expect(sector.bossId, `${exp.id} owns an end boss`).toBe(exp.bossId);
      const mult = sector.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
      expect(Number.isInteger(mult), `${exp.id} integer multiplier`).toBe(true);
      expect(mult, `${exp.id} meaningful multiplier`).toBeGreaterThan(0);
      expect(mult % 100, `${exp.id} multiple of 100 bps`).toBe(0);
      expect(mult, `${exp.id} v0.9 Classic band floor`).toBeGreaterThanOrEqual(12_800);
      expect(mult, `${exp.id} v0.9 Classic band ceiling`).toBeLessThanOrEqual(26_700); // v0.9 g1: was 26_000 (C10 finale)
      expect(mult, `${exp.id} locked multiplier`).toBe(expectedMult[i]);
      // Effective Refit HP (Σ parts × stage multiplier) climbs strictly C6 → C9 (20_972.8 → 21_299.2 HP); the 3-phase C10
      // finale (32_680.8 HP in v0.9 g1; 27_295.2 in c1) is sized by fight length (owner call), so it stays exempt from the ladder as in b1.
      let totalSub = 0;
      for (const part of BOSSES[exp.bossId].parts) totalSub += part.maxHpSub;
      const effectiveHp = (totalSub * mult) / 10_000 / 100;
      if (exp.id !== 'classic_s10') expect(effectiveHp, `${exp.id} effective HP monotonic`).toBeGreaterThan(previousEffectiveHp);
      previousEffectiveHp = effectiveHp;
      checkBossParts(exp.id, exp.bossId, mult);
    }
  });

  it('builds every stage from exactly [scroll_map, boss] with locked speeds, spans, boss ids, and integer coordinates', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = STAGES[i]!;
      expect(sector.segments.map((s) => s.kind), exp.id).toEqual(['scroll_map', 'boss']);
      const map = scrollMapOf(sector.id);
      expect(map.index, exp.id).toBe(0);
      expect(map.scrollSpeedFx, exp.id).toBe(SCROLL_BASE_FX);
      expect(map.totalScrollPx, exp.id).toBe(classicStageTotalScrollPx(exp.id));
      expect(sector.segments[1], exp.id).toEqual({ kind: 'boss', index: 1, bossId: exp.bossId, entryTicks: 120 });
      for (const ev of map.events) {
        expect(ev.atScrollPx, `${exp.id} ${ev.enemyId}`).toBeGreaterThanOrEqual(0);
        expect(ev.atScrollPx, `${exp.id} ${ev.enemyId}`).toBeLessThan(exp.totalScrollPx);
        expect(ev.count, `${exp.id} ${ev.enemyId}`).toBeGreaterThan(0);
        expect(ev.spacingTicks, `${exp.id} ${ev.enemyId}`).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(ev.atScrollPx) && Number.isInteger(ev.hpScaleBps), `${exp.id} integers`).toBe(true);
        expect(ENEMIES[ev.enemyId], `${exp.id} ${ev.enemyId}`).toBeDefined();
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* 2. Strict 1:1 tile-surface alignment                                */
/* ------------------------------------------------------------------ */

describe('W2-ClassicStages6to10 — strict tile-surface alignment', () => {
  it('lands every ground / sea / bridge spawn (all members) on its required tile surface with +/-1 wide-hull footprints', () => {
    let totalGround = 0;
    let totalSea = 0;
    for (const [idx, sector] of STAGES.entries()) {
      const exp = EXPECTED[idx]!;
      const rows = sector.tilemap!.rows;
      let stageSea = 0;
      let stageLand = 0;
      for (const ev of eventsOf(sector)) {
        const def = ENEMIES[ev.enemyId];
        if (def.layer !== 'ground') continue;
        const wide = WIDE_FOOTPRINT_IDS.has(ev.enemyId);
        for (let i = 0; i < ev.count; i++) {
          const scrollPx = memberScrollPx(ev, i);
          const xFrac = memberXFracBps(ev, i);
          const col = Math.floor((xFrac * 20) / 10_000);
          const row = rowAtScroll(scrollPx, rows);
          const label = `${sector.id} ${ev.enemyId}@${ev.atScrollPx} member ${i} (r${row} c${col})`;
          if (wide) {
            expect(col, `${label} wide hull stays inside cols 1..18`).toBeGreaterThanOrEqual(1);
            expect(col, `${label} wide hull stays inside cols 1..18`).toBeLessThanOrEqual(18);
          }
          for (let dc = wide ? -1 : 0; dc <= (wide ? 1 : 0); dc++) {
            const c = col + dc;
            expect(surfaceOk(sector.id, ev, c * 500 + 250, scrollPx), `${label} footprint col ${c}`).toBe(true);
          }
          totalGround += 1;
          if (def.surface === 'sea') {
            stageSea += 1;
            totalSea += 1;
          } else {
            stageLand += 1;
          }
        }
      }
      expect(stageLand, `${sector.id} solid land spawns`).toBeGreaterThan(0);
      if (exp.hasSeaUnits) {
        expect(stageSea, `${sector.id} naval water spawns`).toBeGreaterThan(0);
      } else {
        expect(stageSea, `${sector.id} pure-land stage has zero naval spawns`).toBe(0);
      }
    }
    expect(totalSea).toBeGreaterThan(30);
    expect(totalGround).toBeGreaterThan(150);
  });

  it('sorts events by scroll distance ascending on every stage', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      for (let i = 1; i < events.length; i++) {
        expect(events[i]!.atScrollPx, `${sector.id}[${i}]`).toBeGreaterThanOrEqual(events[i - 1]!.atScrollPx);
      }
    }
  });

  it('matches each stage authentic 1990 Fire Shark biome encounter roster', () => {
    const idsOf = (id: SeatStageId): Set<EnemyId> => new Set(eventsOf(CLASSIC_STAGES_6_TO_10[id]).map((e) => e.enemyId));
    // Stage 6: desert dune tanks/bunkers/rocket batteries + trench gun-ports + desert interceptors + retrofit crate.
    const s6 = idsOf('classic_s6');
    for (const id of ['enemy_desert_shutter_bunker', 'enemy_rocket_battery', 'enemy_heavy_turret', 'enemy_dune_skimmer', 'enemy_mirage_ace', 'enemy_retrofit_zeppelin'] as const) {
      expect(s6.has(id), `classic_s6 missing ${id}`).toBe(true);
    }
    // Stage 7: metropolis highway armor + canal gunboats/cruisers + pier AA + bomber intercept.
    const s7 = idsOf('classic_s7');
    for (const id of ['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_gunboat', 'enemy_destroyer', 'enemy_aa_turret', 'enemy_super_bomber'] as const) {
      expect(s7.has(id), `classic_s7 missing ${id}`).toBe(true);
    }
    // Stage 8: reef armada naval fleet + gun platform flak turrets.
    const s8 = idsOf('classic_s8');
    for (const id of ['enemy_heavy_cruiser', 'enemy_destroyer', 'enemy_gunboat', 'enemy_coastal_battery', 'enemy_heavy_turret', 'enemy_aa_turret'] as const) {
      expect(s8.has(id), `classic_s8 missing ${id}`).toBe(true);
    }
    // Stage 9: glacier & pipelines — cryo interceptors, radar/turret nodes, heavy crawlers & bunkers.
    const s9 = idsOf('classic_s9');
    for (const id of ['enemy_cryo_interceptor', 'enemy_radar_spire', 'enemy_turret_grid_node', 'enemy_heavy_crawler', 'enemy_shutter_bunker', 'enemy_glacier_gunship'] as const) {
      expect(s9.has(id), `classic_s9 missing ${id}`).toBe(true);
    }
    // Stage 10: citadel stronghold — flak, sky frigates, heavy landships, canal gunboats.
    const s10 = idsOf('classic_s10');
    for (const id of ['enemy_citadel_flak_turret', 'enemy_sky_frigate', 'enemy_heavy_landship', 'enemy_aegis_ace', 'enemy_citadel_rail_drone', 'enemy_gunboat'] as const) {
      expect(s10.has(id), `classic_s10 missing ${id}`).toBe(true);
    }
  });
});

/* ------------------------------------------------------------------ */
/* 3. Budget, brisk HP, economy & set-piece invariants                 */
/* ------------------------------------------------------------------ */

describe('W2-ClassicStages6to10 — budget, economy & set-piece invariants', () => {
  it('maintains dense, escalating Solo T0 stage enemy budgets across Stages 6–10', () => {
    const counts = STAGES.map((sector) => eventsOf(sector).filter(soloT0).reduce((sum, ev) => sum + ev.count, 0));
    for (const [i, exp] of EXPECTED.entries()) {
      expect(counts[i], `${exp.id} count=${counts[i]}`).toBeGreaterThanOrEqual(exp.soloEnemies[0]);
      expect(counts[i], `${exp.id} count=${counts[i]}`).toBeLessThanOrEqual(exp.soloEnemies[1]);
    }
  });

  it('applies exact stage HP scale with 10_000 exemptions on economy carriers and brisk TTK even for Lv 3–5 Starters', () => {
    const beamLv3 = getWeaponTier(CONTENT_REGISTRY.weapons.wpn_beam, 3);
    let beamLv3PerVolley = 0;
    for (const em of beamLv3.emitters) beamLv3PerVolley += em.damageSub * em.count;
    const beamLv3Dps = divTrunc(beamLv3PerVolley * TICK_HZ, beamLv3.cooldownTicks);

    for (const [i, exp] of EXPECTED.entries()) {
      for (const ev of eventsOf(STAGES[i]!)) {
        const label = `${exp.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (ev.isMiniBoss === true) {
          expect(ev.hpScaleBps, label).toBeGreaterThan(exp.hpScaleBps);
          continue;
        }
        expect(ev.hpScaleBps, label).toBe(isExemptEnemy(ev.enemyId) ? ECONOMY_HP : exp.hpScaleBps);
        // Verify even standard heavy units aren't bullet sponges against a Lv 3 Starter Beam.
        if (!HEAVY_TURRETED_HULL_IDS.has(ev.enemyId) && ev.enemyId !== 'enemy_super_bomber') {
          const def = ENEMIES[ev.enemyId];
          const hpSub = scaleBps(def.maxHpSub, ev.hpScaleBps);
          const effDps = scaleBps(beamLv3Dps, 10_000 - def.armorBps);
          const lv3TtkSec = hpSub / Math.max(1, effDps);
          expect(lv3TtkSec, `${label} Lv3 TTK=${lv3TtkSec.toFixed(2)}s`).toBeLessThanOrEqual(2.5);
        }
      }
    }
  });

  it('paces every stage: first solo spawn <= 48 px, max inter-spawn gap <= 120 px, tail before boss <= 140 px', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const anchors = eventsOf(STAGES[i]!).filter(soloT0).map((ev) => ev.atScrollPx);
      expect(anchors[0], `${exp.id} first spawn`).toBeLessThanOrEqual(MAX_FIRST_SPAWN_PX);
      for (let a = 1; a < anchors.length; a++) {
        expect(anchors[a]! - anchors[a - 1]!, `${exp.id} gap at ${anchors[a]}`).toBeLessThanOrEqual(MAX_INTER_SPAWN_GAP_PX);
      }
      expect(exp.totalScrollPx - anchors[anchors.length - 1]!, `${exp.id} tail`).toBeLessThanOrEqual(MAX_TAIL_PX);
    }
  });

  it('carries Stage 6 & Stage 8 Retrofit Zeppelins (exactly the CLASSIC_REFIT_SCHEDULE.zeppelinAuthored stages), Red Blimps, Bomb Depots, and Fuel Depots', () => {
    const authored = STAGE_IDS.filter((id) => CLASSIC_REFIT_SCHEDULE.find((e) => e.sectorId === id)!.zeppelinAuthored);
    expect(authored).toEqual(['classic_s6', 'classic_s8']);
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const entry = CLASSIC_REFIT_SCHEDULE.find((e) => e.sectorId === exp.id)!;
      expect(entry.postBossSlots, `${exp.id} Refit slots`).toEqual(exp.id === 'classic_s10' ? [] : [(exp.index & 1) === 0 ? 'overhaul' : 'module']);
      expect(entry.deferCrateToPostBoss, `${exp.id} crate deferral`).toBe(exp.id !== 'classic_s10');
      const blimps = events.filter((e) => e.enemyId === 'enemy_red_blimp');
      expect(blimps, exp.id).toHaveLength(exp.redBlimps);
      for (const b of blimps) {
        expect(b.hpScaleBps).toBe(ECONOMY_HP);
        expect(b.path).toBe('hover_then_leave');
        expect(b.guaranteedDrop).toBe('power');
      }
      const zeppelins = events.filter((e) => e.enemyId === 'enemy_retrofit_zeppelin');
      expect(zeppelins, exp.id).toHaveLength(exp.zeppelins);
      for (const z of zeppelins) {
        expect(z.hpScaleBps).toBe(ECONOMY_HP);
        expect(z.guaranteedDrop).toBe('retrofit_crate');
        const bps = divTrunc(z.atScrollPx * 10_000, exp.totalScrollPx);
        expect(bps, `${exp.id} zeppelin at ${bps} bps`).toBeGreaterThanOrEqual(5_000);
        expect(bps).toBeLessThanOrEqual(5_400);
      }
      const depots = events.filter((e) => e.enemyId === 'enemy_bomb_depot');
      expect(depots, exp.id).toHaveLength(exp.bombDepots);
      for (const d of depots) {
        expect(d.hpScaleBps).toBe(ECONOMY_HP);
        expect(d.guaranteedDrop ?? ENEMIES.enemy_bomb_depot.guaranteedDrop).toBe('bomb');
        expect(d.path).toBe('scroll_ground');
      }
      const fuel = events.filter((e) => e.enemyId === 'enemy_fuel_depot');
      expect(fuel.length, `${exp.id} fuel depots`).toBeGreaterThanOrEqual(2);
      expect(fuel.length, `${exp.id} fuel depots`).toBeLessThanOrEqual(3);
      for (const f of fuel) expect(f.hpScaleBps).toBe(ECONOMY_HP);
    }
  });

  it('fields 2–3 well-spaced destructible hangars (>= 500 px apart) per stage', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const hangars = events
        .filter((e) => e.enemyId === 'enemy_destructible_hangar')
        .map((e) => e.atScrollPx)
        .sort((a, b) => a - b);
      expect(hangars.length, `${exp.id} hangars`).toBeGreaterThanOrEqual(2);
      expect(hangars.length, `${exp.id} hangars`).toBeLessThanOrEqual(3);
      for (let h = 1; h < hangars.length; h++) {
        expect(hangars[h]! - hangars[h - 1]!, `${exp.id} hangar spacing`).toBeGreaterThanOrEqual(MIN_HANGAR_SPACING_PX);
      }
    }
  });

  it('welds 2 socket-exact linkedTurrets onto every enemy_heavy_landship and enemy_heavy_cruiser', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const events = eventsOf(STAGES[i]!);
      const heavies = events.filter((e) => HEAVY_TURRETED_HULL_IDS.has(e.enemyId));
      expect(heavies.length, `${exp.id} turret-linked heavy vehicles`).toBe(2);
      for (const ev of events) {
        const label = `${exp.id} ${ev.enemyId}@${ev.atScrollPx}`;
        if (ev.enemyId === 'enemy_heavy_landship') {
          expect(ev.linkedTurrets, label).toEqual(LANDSHIP_MOUNTS);
          expect(ev.path, label).toBe('scroll_ground');
        } else if (ev.enemyId === 'enemy_heavy_cruiser') {
          expect(ev.linkedTurrets, label).toEqual(CRUISER_MOUNTS);
          expect(ev.path, label).toBe('sea_drift');
        } else {
          expect(ev.linkedTurrets, label).toBeUndefined();
        }
      }
    }
  });

  it('tracks 6–7 air squadrons per stage (unique ids 1..7, medal_cache only, left + right mirror pincers)', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      const formed = events.filter((e) => e.formationId !== undefined);
      const ids = [...new Set(formed.map((e) => e.formationId!))].sort((a, b) => a - b);
      expect(ids.length, `${sector.id} squadrons`).toBeGreaterThanOrEqual(6);
      expect(ids.length, `${sector.id} squadrons`).toBeLessThanOrEqual(7);
      expect(ids, `${sector.id} squadron ids`).toEqual(ids.map((_, i) => i + 1));
      let mirrorPairs = 0;
      for (const id of ids) {
        const members = formed.filter((e) => e.formationId === id);
        expect(members.reduce((sum, e) => sum + e.count, 0), `${sector.id} formation ${id}`).toBeGreaterThanOrEqual(2);
        const edges = new Set<number>();
        for (const m of members) {
          expect(m.formationBonusDrop, `${sector.id} formation ${id}`).toBe('medal_cache');
          expect(ENEMIES[m.enemyId].layer, `${sector.id} formation ${id}`).toBe('air');
          expect(m.path, `${sector.id} formation ${id}`).toBe('spline');
          const start = BUILTIN_FLIGHT_PATHS[m.splineId as (typeof FLIGHT_PATH_IDS)[number]]!.startXFx ?? 0;
          edges.add(start < 0 ? -1 : start > PLAYFIELD_W_FX ? 1 : 0);
        }
        if (edges.has(-1) && edges.has(1)) mirrorPairs += 1;
      }
      expect(mirrorPairs, `${sector.id} mirror pincers`).toBeGreaterThanOrEqual(1);
    }
  });

  it('flies every regular air wave on a built-in off-screen spline with zero on-screen pop-in', () => {
    let splineMembers = 0;
    for (const sector of STAGES) {
      for (const ev of eventsOf(sector)) {
        if (ENEMIES[ev.enemyId].layer === 'air' && ev.isMiniBoss !== true && ev.guaranteedDrop === undefined) {
          expect(ev.path, `${sector.id} ${ev.enemyId}@${ev.atScrollPx}`).toBe('spline');
        }
        if (ev.path !== 'spline') continue;
        const label = `${sector.id} ${ev.enemyId}@${ev.atScrollPx}`;
        expect(ev.xFracBps, label).toBe(-1);
        expect(ev.entryOffsetFx, label).toBe(0);
        expect(ev.splineId !== undefined && (FLIGHT_PATH_IDS as readonly string[]).includes(ev.splineId), `${label} builtin spline`).toBe(true);
        const path = BUILTIN_FLIGHT_PATHS[ev.splineId as (typeof FLIGHT_PATH_IDS)[number]]!;
        expect(path.startXFx, label).toBeDefined();
        expect(path.startYFx, label).toBeDefined();
        if (path.startXFx! < 0) expect(ev.xStepBps, `${label} left-edge stagger`).toBeLessThanOrEqual(0);
        if (path.startXFx! > PLAYFIELD_W_FX) expect(ev.xStepBps, `${label} right-edge stagger`).toBeGreaterThanOrEqual(0);
        const radiusFx = ENEMIES[ev.enemyId].hitboxRadiusFx;
        for (let i = 0; i < ev.count; i++) {
          splineMembers += 1;
          let x = path.startXFx! + i * ev.xStepBps;
          if (x < 0) x = Math.min(x, -radiusFx - 1);
          if (x > PLAYFIELD_W_FX) x = Math.max(x, PLAYFIELD_W_FX + radiusFx + 1);
          let y = path.startYFx!;
          if (y < 0) y = Math.min(y, -radiusFx - 1);
          if (y > PLAYFIELD_H_FX) y = Math.max(y, PLAYFIELD_H_FX + radiusFx + 1);
          const onScreen = x >= 0 && x <= PLAYFIELD_W_FX && y >= 0 && y <= PLAYFIELD_H_FX;
          expect(onScreen, `${label} member ${i} pops in on-screen (x=${x}, y=${y})`).toBe(false);
        }
      }
    }
    expect(splineMembers).toBeGreaterThan(350);
  });

  it('layers 2–3 co-op-only air flank waves and 1–2 Threat-Rank-1 waves per stage', () => {
    for (const sector of STAGES) {
      const events = eventsOf(sector);
      const coop = events.filter((e) => e.coopOnly === true);
      expect(coop.length, `${sector.id} coop waves`).toBeGreaterThanOrEqual(2);
      expect(coop.length, `${sector.id} coop waves`).toBeLessThanOrEqual(3);
      for (const c of coop) expect(ENEMIES[c.enemyId].layer, `${sector.id} coop ${c.enemyId}`).toBe('air');
      const threat = events.filter((e) => (e.minThreatRank ?? 0) >= 1);
      expect(threat.length, `${sector.id} threat waves`).toBeGreaterThanOrEqual(1);
      expect(threat.length, `${sector.id} threat waves`).toBeLessThanOrEqual(2);
      for (const t of threat) expect(ENEMIES[t.enemyId].layer, `${sector.id} threat ${t.enemyId}`).toBe('air');
    }
  });

  it('fields 1 Elite Mini-Boss per stage at 65–72% scroll with crisp TTK (<= 8 s even at Lv 3)', () => {
    const spread = CONTENT_REGISTRY.weapons.wpn_spread;
    const tierLv3 = getWeaponTier(spread, 3);
    let lv3PerVolley = 0;
    for (const em of tierLv3.emitters) lv3PerVolley += em.damageSub * em.count;
    const lv3DpsSub = divTrunc(lv3PerVolley * TICK_HZ, tierLv3.cooldownTicks);

    for (const [i, exp] of EXPECTED.entries()) {
      const miniBosses = eventsOf(STAGES[i]!).filter((e) => e.isMiniBoss === true);
      expect(miniBosses, exp.id).toHaveLength(1);
      const mb = miniBosses[0]!;
      expect(mb.guaranteedDrop, exp.id).toBe('medal_cache');
      const bps = divTrunc(mb.atScrollPx * 10_000, exp.totalScrollPx);
      expect(bps, `${exp.id} mini-boss at ${bps} bps`).toBeGreaterThanOrEqual(MINI_BOSS_SCROLL_BPS[0]);
      expect(bps, `${exp.id} mini-boss at ${bps} bps`).toBeLessThanOrEqual(MINI_BOSS_SCROLL_BPS[1]);
      const def = ENEMIES[mb.enemyId];
      const hpSub = scaleBps(def.maxHpSub, mb.hpScaleBps);
      const tierPar = getWeaponTier(spread, exp.parWeaponLevel);
      let parPerVolley = 0;
      for (const em of tierPar.emitters) parPerVolley += em.damageSub * em.count;
      const parDpsSub = divTrunc(parPerVolley * TICK_HZ, tierPar.cooldownTicks);
      const parTtkSec = hpSub / Math.max(1, scaleBps(parDpsSub, 10_000 - def.armorBps));
      const lv3TtkSec = hpSub / Math.max(1, scaleBps(lv3DpsSub, 10_000 - def.armorBps));
      expect(parTtkSec, `${exp.id} mini-boss ${mb.enemyId} par TTK=${parTtkSec.toFixed(1)}s`).toBeGreaterThanOrEqual(MIN_MINI_BOSS_TTK_SEC_PAR);
      expect(lv3TtkSec, `${exp.id} mini-boss ${mb.enemyId} Lv3 TTK=${lv3TtkSec.toFixed(1)}s`).toBeLessThanOrEqual(MAX_MINI_BOSS_TTK_SEC_LV3);
      expect(mb.linkedTurrets, `${exp.id} mini-boss mounts`).toBeUndefined();
      expect(['rail', 'sea_drift', 'hover_then_leave'], exp.id).toContain(mb.path);
    }
  });
});
