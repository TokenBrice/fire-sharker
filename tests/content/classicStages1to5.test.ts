/**
 * Fire Sharker v0.7 — 1:1 Fire Shark (1990 Mega Drive) Classic Stages 1–5 gates (`W2-ClassicStages1to5`,
 * migrated off the v0.6 gate: weapon-bound aircraft, deterministic Refit Bay, pure Score, no airframes /
 * Salvage / legacy loadouts).
 *
 *  1. Exact stage table: identity, act, authentic `bgm_classic_s1..5`, tech tier, boss (`classic_s1` has
 *     `bossId: null`, exact 1 `scroll_map` segment, ZERO boss segment, and exact `takeoffIntro`; S2..S5 pair
 *     with `boss_c2_gantry..boss_c5_hover_tank`), `totalScrollPx === classicStageTotalScrollPx(sectorId)`.
 *  2. Strict tile-surface alignment: every `layer === 'ground'` wave member (spaced members included) sits on
 *     `isClassicWaterTile` (`surface === 'sea'`), `BRIDGE === 7` (`enemy_destructible_bridge`) or
 *     `isClassicSolidLandTile` (land units), with `col - 1` and `col + 1` also checked for wide hulls
 *     (`enemy_heavy_landship`, `enemy_heavy_cruiser`, `enemy_destructible_hangar`, `enemy_destructible_bridge`,
 *     `enemy_classic_heavy_tank`).
 *  3. Authentic Stage 1–5 set pieces, economy & spline zero pop-in:
 *     - Stage 1 opening 5-scout V-wave (`atScrollPx` 18..30) + early power carrier + 1 bomb + 1 retrofit crate
 *       + 2× Heavy Olive Super-Tank mini-bosses (`enemy_classic_heavy_tank` @ 55–62% & 85–88%).
 *     - Socket-exact welded `enemy_heavy_turret` mounts on every `enemy_heavy_landship` / `enemy_heavy_cruiser`.
 *     - Stage 5 destructible bridges strictly on tile 7, moat naval units strictly on water.
 *     - Zeppelins exactly on the `CLASSIC_REFIT_SCHEDULE.zeppelinAuthored` stages (C1, C2, C5); C1 / C5 defer
 *       their crate into the post-stage Refit Bay, C2's drops a `medal_cache` (v0.9 g1 8-Module cadence);
 *       locked `bossHpMultBps` resolves through the live boss spawn.
 *     - Zero on-screen spline pop-in & strictly sorted scroll events.
 *  4. Live baseline playtest (`campaignBotInput('baseline', ...)`, Lv 1 `wpn_spread` = FS-2 Cyan Shrike, stock lives,
 *    deterministic Refit Bay auto-picks):
 *     - Stage 1 clears cleanly with ZERO boss segment, killing BOTH `enemy_classic_heavy_tank` mini-bosses.
 *     - Continuous `classic_s1 -> classic_s2 -> classic_s3 -> classic_s4 -> classic_s5` clears all 5 stages
 *       with ZERO boss timeouts, killing both Stage 1 mini-bosses and all 4 bosses (`boss_c2_gantry..boss_c5_hover_tank`),
 *       banking pure Score, bit-identical across 2 runs!
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CLASSIC_STAGES_1_TO_5 } from '@content/classic/classicStages1to5';
import {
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
import { resolveFlightPath, type SplinePathDef } from '@content/flightPaths';
import { CONTENT_REGISTRY } from '@content/registry';
import type { DraftCommand } from '@content/v07SimTypes';
import {
  getWeaponTier,
  type BossId,
  type CampaignSectorId,
  type ContentRegistry,
  type ScrollSpawnEventDef,
  type SegmentDef,
  type SectorDef,
  type SemanticTileKind,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { DEFAULT_BOSS_HP_MULT_BPS, MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SCROLL_BASE_FX, TICK_HZ } from '@sim/constants';
import { clampInt, divTrunc, fxMul, fxSin, scaleBps } from '@sim/math/fixed';
import { freeSlot } from '@sim/state/pools';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import { initSectorTimeline, spawnEnemyFromEvent } from '@sim/systems/timeline';
import { campaignBotInput, createV07WorldInit, pickRefitOfferForBot } from '../sim/bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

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

const WIDE_LAND_HULL_IDS: ReadonlySet<string> = new Set([
  'enemy_heavy_landship',
  'enemy_destructible_hangar',
  'enemy_classic_heavy_tank',
]);
const WIDE_SEA_HULL_IDS: ReadonlySet<string> = new Set(['enemy_heavy_cruiser']);
const WIDE_BRIDGE_HULL_IDS: ReadonlySet<string> = new Set(['enemy_destructible_bridge']);
// v0.8 R1: pods sit on the v0.8 hull rig sockets (`V8_UNIT_RIGS` linkedSockets; landship (0,-15)/(0,11) px,
// cruiser (0,-47)/(0,41) px).
const LANDSHIP_MOUNTS = [{ offsetXFx: 0, offsetYFx: -3_840 }, { offsetXFx: 0, offsetYFx: 2_816 }];
const CRUISER_MOUNTS = [{ offsetXFx: 0, offsetYFx: -12_032 }, { offsetXFx: 0, offsetYFx: 10_496 }];
const BRIDGE_TILE = 7;
const HANGAR_PAD_TILES: ReadonlySet<number> = new Set([9, 14, 16]); // TARMAC / STEEL_DECK / FORTRESS_WALL
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;

/** Registry overlay exposing Classic Stages 1–5 for isolated 5-stage campaign runs. */
const CLASSIC_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  classicSectors: CLASSIC_STAGES_1_TO_5 as unknown as NonNullable<ContentRegistry['classicSectors']>,
  classicSectorOrder: STAGE_ORDER,
};

function scrollMapOf(sectorId: ClassicStageId1to5): Extract<SegmentDef, { kind: 'scroll_map' }> {
  const seg = CLASSIC_STAGES_1_TO_5[sectorId].segments[0];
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
      const world = launchClassicRun(CLASSIC_REGISTRY, 'wpn_spread', row.index, 1);
      spawnBoss(world, row.bossId, CLASSIC_REGISTRY);
      const def = BOSSES[row.bossId];
      let unfolded = 0;
      for (const part of def.parts) {
        if ((part.activeFromPhase ?? 0) > 0) continue;
        const slot = world.pools.enemies.find((e) => e.active && e.bossPartId === part.id);
        expect(slot, `${row.id} ${part.id} unfolds`).toBeDefined();
        expect(slot!.maxHpSub, `${row.id} ${part.id} stage-scaled HP`).toBe(scaleBps(part.maxHpSub, mult));
        unfolded += 1;
      }
      expect(unfolded, `${row.id} phase-0 parts`).toBeGreaterThan(0);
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
    const world = launchClassicRun(CLASSIC_REGISTRY, 'wpn_spread', 0, 1);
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

describe('Classic Stages 1–5 — strict tile-surface alignment', () => {
  const SEA_DRIFT_AMPLITUDE_FX = 3_072;
  const SEA_DRIFT_MARGIN_FX = 3_072;

  for (const row of STAGE_TABLE) {
    it(`${row.id}: every ground / naval / rail / bridge wave member (and +/-1 col wide footprint) stays on its required surface across spawn and full on-screen movement`, () => {
      const seg = scrollMapOf(row.id);
      const events = seg.events;
      const violations: string[] = [];
      let groundMembers = 0;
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
        const isWide =
          WIDE_LAND_HULL_IDS.has(ev.enemyId) ||
          WIDE_SEA_HULL_IDS.has(ev.enemyId) ||
          WIDE_BRIDGE_HULL_IDS.has(ev.enemyId);
        const surfaceValid = (tile: SemanticTileKind): boolean =>
          isBridge ? tile === BRIDGE_TILE : isSea ? isClassicWaterTile(tile) : isClassicSolidLandTile(tile);

        for (let i = 0; i < ev.count; i++) {
          groundMembers += 1;
          const xFracBps = memberXFracBps(ev, i);
          const atScrollPx = ev.atScrollPx + i * ev.spacingTicks;
          const lanes = isWide ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
          for (const lane of lanes) {
            const tile = classicTileAtScroll(row.id, lane, atScrollPx);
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
            const tile = classicTileAtScroll(row.id, curXFrac, worldScrollPx);
            if (!surfaceValid(tile)) {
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
      expect(violations, row.id).toEqual([]);
      expect(groundMembers, row.id).toBeGreaterThan(25);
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
    const world = launchClassicRun(CLASSIC_REGISTRY, 'wpn_spread', STAGE_ORDER.length - 1, 7);
    const violations: string[] = [];
    let membersChecked = 0;
    for (const row of STAGE_TABLE) {
      initSectorTimeline(world, row.id, row.index, CLASSIC_REGISTRY);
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
          spawnEnemyFromEvent(world, ev, i, CLASSIC_REGISTRY);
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

/* ------------------------------------------------------------------ */
/* 4. Live baseline playtest (baseline bot, Lv 1 Spread = Cyan Shrike) */
/* ------------------------------------------------------------------ */

interface StageTelemetry {
  readonly sectorId: CampaignSectorId;
  readonly startTick: number;
  readonly bossSpawnTick: number;
  readonly clearTick: number;
  readonly stageTicks: number;
  readonly bossTicks: number;
  readonly bossIdEncountered: BossId | null;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly weaponLevelAtEnd: number;
  readonly deaths: number;
  readonly lives: number;
  readonly stageSpawned: number;
  readonly stageKills: number;
  readonly heavyTanksSpawned: number;
  readonly heavyTanksKilled: number;
  readonly peakStageBullets: number;
  readonly peakBullets: number;
}

interface RunResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly draftCommands: readonly DraftCommand[];
  readonly finalHash: number;
  readonly finalSerialized: Readonly<Record<string, unknown>>;
}

function launchClassicRun(registry: ContentRegistry, weaponId: WeaponId, maxSectorIndex: number, seed: number): WorldState {
  const init = createV07WorldInit({
    seed,
    sectorId: 'classic_s1',
    registry,
    weapons: [weaponId, null],
    startWeaponLevel: 1,
    maxSectorIndex,
  });
  const world = createWorldState({ ...init, rules: { ...init.rules, maxWeaponLevel: MAX_WEAPON_LEVEL } });
  initSectorTimeline(world, 'classic_s1', 0, registry);
  return world;
}

function isNewStageHull(slot: WorldState['pools']['enemies'][number], seen: Set<number>): boolean {
  if (!slot.active || slot.bossPartId !== null || slot.parentEnemyUid >= 0 || slot.uid < 0) return false;
  if (seen.has(slot.uid)) return false;
  seen.add(slot.uid);
  return true;
}

function runBaselineBot(
  registry: ContentRegistry,
  weaponId: WeaponId,
  maxSectorIndex: number,
  seed: number,
  maxTicks: number,
): RunResult {
  const world = launchClassicRun(registry, weaponId, maxSectorIndex, seed);
  const stepOpts = { maxSectorIndex };
  const draftCommands: DraftCommand[] = [];
  const seen = new Set<number>();
  const activeHeavyTanks = new Map<number, number>(); // uid -> last hpSub
  const stages: StageTelemetry[] = [];
  let sectorId: CampaignSectorId = 'classic_s1';
  let startTick = 0;
  let bossSpawnTick = -1;
  let bossIdEncountered: BossId | null = null;
  let bossDefeated = false;
  let bossTimedOut = false;
  let stageSpawned = 0;
  let heavyTanksSpawned = 0;
  let heavyTanksKilled = 0;
  let peakStageBullets = 0;
  let peakBullets = 0;
  let killsAtBoss = 0;
  let deathsAtStageStart = world.players[0]!.stats.deaths;
  let killsAtStageStart = 0;

  const flushStage = (clearTick: number): void => {
    const finalStageKills = bossSpawnTick >= 0 ? killsAtBoss : world.players[0]!.stats.kills - killsAtStageStart;
    stages.push({
      sectorId,
      startTick,
      bossSpawnTick,
      clearTick,
      stageTicks: bossSpawnTick >= 0 ? bossSpawnTick - startTick : clearTick - startTick,
      bossTicks: bossSpawnTick >= 0 ? clearTick - bossSpawnTick : 0,
      bossIdEncountered,
      bossDefeated,
      bossTimedOut,
      weaponLevelAtEnd: world.players[0]!.weaponLevel,
      deaths: world.players[0]!.stats.deaths - deathsAtStageStart,
      lives: world.players[0]!.lives,
      stageSpawned,
      stageKills: finalStageKills,
      heavyTanksSpawned,
      heavyTanksKilled,
      peakStageBullets,
      peakBullets,
    });
  };

  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    // Deterministic Refit Bay (Overhaul on odd stages, Module on even ones): the bot picks card 0 for every pilot.
    if (world.phase === 'RefitOffer' && world.refitOffer.active) {
      const applied = pickRefitOfferForBot(world, registry);
      if (applied.length === 0) break;
      draftCommands.push(...applied);
      continue;
    }
    if (world.phase !== 'Playing') break;

    // Snapshot active Stage 1 heavy tank mini-bosses before stepping.
    const preHeavy = new Map<number, { x: number; y: number }>();
    for (const e of world.pools.enemies) {
      if (e.active && e.enemyId === 'enemy_classic_heavy_tank') preHeavy.set(e.uid, { x: e.x, y: e.y });
    }

    stepWorld(world, campaignBotInput('baseline', world, 0, 0, registry), 0, registry, stepOpts);

    // Track `enemy_classic_heavy_tank` kills: disappeared while on-screen with a matching ground `enemy_destroyed` event.
    if (preHeavy.size > 0) {
      const stillActive = new Set<number>();
      for (const e of world.pools.enemies) {
        if (e.active && e.enemyId === 'enemy_classic_heavy_tank') stillActive.add(e.uid);
      }
      for (const [uid, pos] of preHeavy) {
        if (stillActive.has(uid)) continue;
        let matchedKill = false;
        for (let i = 0; i < world.events.count; i++) {
          const ev = world.events.events[i]!;
          if (ev.type === 'enemy_destroyed' && ev.kind === 'ground' && ev.size === 'large' && Math.abs(ev.xFx - pos.x) <= 2_048 && Math.abs(ev.yFx - pos.y) <= 2_048) {
            matchedKill = true;
            break;
          }
        }
        if (matchedKill) heavyTanksKilled += 1;
      }
    }

    if (!world.boss.active && world.boss.bossId === null) {
      for (const e of world.pools.enemies) {
        if (isNewStageHull(e, seen)) {
          stageSpawned += 1;
          if (e.enemyId === 'enemy_classic_heavy_tank') {
            heavyTanksSpawned += 1;
            activeHeavyTanks.set(e.uid, e.hpSub);
          }
        }
      }
    }
    if (bossSpawnTick < 0 && world.boss.active) {
      bossSpawnTick = world.tick;
      bossIdEncountered = world.boss.bossId;
      killsAtBoss = world.players[0]!.stats.kills - killsAtStageStart;
    }
    if (world.boss.defeated) bossDefeated = true;
    if (world.boss.timedOut) bossTimedOut = true;

    let bullets = 0;
    for (const b of world.pools.enemyBullets) if (b.active) bullets += 1;
    if (bullets > peakBullets) peakBullets = bullets;
    if (bossSpawnTick < 0 && bullets > peakStageBullets) peakStageBullets = bullets;

    if (world.timeline.sectorId !== sectorId) {
      flushStage(world.tick);
      sectorId = world.timeline.sectorId as CampaignSectorId;
      startTick = world.tick;
      bossSpawnTick = -1;
      bossIdEncountered = null;
      bossDefeated = false;
      bossTimedOut = false;
      stageSpawned = 0;
      heavyTanksSpawned = 0;
      heavyTanksKilled = 0;
      peakStageBullets = 0;
      peakBullets = 0;
      killsAtBoss = 0;
      deathsAtStageStart = world.players[0]!.stats.deaths;
      killsAtStageStart = world.players[0]!.stats.kills;
      seen.clear();
      activeHeavyTanks.clear();
    }
  }
  flushStage(world.tick);
  return { world, stages, draftCommands, finalHash: computeStateHash(world), finalSerialized: serializeWorldState(world) };
}

describe('Classic Stages 1–5 — live baseline playtest (FS-2 Cyan Shrike)', () => {
  it('Stage 1 (AIRBASE ASSAULT) clears with ZERO boss segment, both Heavy Olive Super-Tanks destroyed, <= 2 deaths & >= 60% kills', { timeout: 180_000 }, () => {
    const run = runBaselineBot(CLASSIC_REGISTRY, 'wpn_spread', 0, 20261207, 20_000);
    const { world } = run;
    const stage = run.stages[0]!;
    const summary = `${stage.sectorId} clear=${stage.clearTick}t stage=${stage.stageTicks}t heavyTanks=${stage.heavyTanksKilled}/${stage.heavyTanksSpawned} lv=${stage.weaponLevelAtEnd} deaths=${stage.deaths} kills=${stage.stageKills}/${stage.stageSpawned} peakBullets=${stage.peakBullets}`;
    console.log(`[classicStages1to5] ${summary}`);
    expect(world.phase, summary).toBe('Victory');
    expect(run.stages, summary).toHaveLength(1);
    // Stage 1 has NO end-stage boss!
    expect(stage.bossIdEncountered, summary).toBeNull();
    expect(stage.bossTicks, summary).toBe(0);
    expect(stage.bossTimedOut, summary).toBe(false);
    // Both Stage 1 Heavy Olive Super-Tank mini-bosses spawned & destroyed cleanly!
    expect(stage.heavyTanksSpawned, summary).toBe(2);
    expect(stage.heavyTanksKilled, summary).toBe(2);
    expect(stage.deaths, summary).toBeLessThanOrEqual(2);
    expect(stage.lives, summary).toBeGreaterThan(0);
    expect(world.players[0]!.status, summary).toBe('Alive');
    expect(stage.peakBullets, summary).toBeLessThanOrEqual(90);
    expect(stage.stageSpawned, summary).toBeGreaterThan(70);
    expect(stage.stageKills / stage.stageSpawned, summary).toBeGreaterThanOrEqual(0.6);
    expect(stage.weaponLevelAtEnd, summary).toBeGreaterThanOrEqual(2);
    // Pure Score: the stage banks Score only.
    expect(world.economy.score, summary).toBeGreaterThan(0);
    expect(world.players[0]!.weaponId, 'weapon-bound aircraft').toBe('wpn_spread');
    expect(world.players[0]!.combatStats.hitboxRadiusFx, 'Shrike hitbox').toBe(448);
  });

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`continuous Stage 1 -> Stage 5 (baseline ${weaponId}) clears all 5 stages, both S1 mini-bosses & all 4 bosses with ZERO timeouts, bit-identical across 2 runs`, { timeout: 300_000 }, () => {
      const first = runBaselineBot(CLASSIC_REGISTRY, weaponId, 4, 20261207, 70_000);
      const summary = first.stages
        .map(
          (s) =>
            `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.bossIdEncountered ?? 'none'}:${s.bossTicks}t,def=${s.bossDefeated},to=${s.bossTimedOut},ht=${s.heavyTanksKilled}/${s.heavyTanksSpawned},lv=${s.weaponLevelAtEnd},deaths=${s.deaths},kills=${s.stageKills}/${s.stageSpawned},peak=${s.peakBullets})`,
        )
        .join(' ');
      console.log(`[classicStages1to5] ${weaponId} total=${first.world.tick}t ${summary}`);
      expect(first.world.phase, `${weaponId} ${summary}`).toBe('Victory');
      expect(first.stages.map((s) => s.sectorId), `${weaponId} ${summary}`).toEqual([...STAGE_ORDER]);

      // Stage 1: no end boss, both Heavy Olive Super-Tanks killed
      const s1 = first.stages[0]!;
      expect(s1.bossIdEncountered, `${weaponId} ${summary}`).toBeNull();
      expect(s1.bossTimedOut, `${weaponId} ${summary}`).toBe(false);
      expect(s1.heavyTanksSpawned, `${weaponId} ${summary}`).toBe(2);
      expect(s1.heavyTanksKilled, `${weaponId} ${summary}`).toBe(2);

      // Stages 2–5: each unique Classic boss defeated with zero timeouts
      const expectedBosses: readonly BossId[] = [
        'boss_c2_gantry',
        'boss_c3_battleship',
        'boss_c4_rail_dome',
        'boss_c5_hover_tank',
      ];
      for (let i = 1; i < first.stages.length; i++) {
        const stage = first.stages[i]!;
        expect(stage.bossIdEncountered, `${weaponId} ${stage.sectorId} bossId`).toBe(expectedBosses[i - 1]);
        expect(stage.bossDefeated, `${weaponId} ${stage.sectorId} boss defeated`).toBe(true);
        expect(stage.bossTimedOut, `${weaponId} ${stage.sectorId} zero boss timeout`).toBe(false);
        expect(stage.bossTicks, `${weaponId} ${stage.sectorId} boss ticks`).toBeGreaterThan(0);
      }
      expect(first.world.players[0]!.status, `${weaponId} ${summary}`).toBe('Alive');
      expect(first.world.economy.score, `${weaponId} pure Score banked`).toBeGreaterThan(0);
      // C1 Overhaul, C2 Module, C3 Overhaul, C4 Module + each Zeppelin crate: the deterministic Refit Bays all resolved.
      expect(first.draftCommands.length, `${weaponId} Refit Bay commands`).toBeGreaterThanOrEqual(4);

      // Bit-identical determinism check
      const second = runBaselineBot(CLASSIC_REGISTRY, weaponId, 4, 20261207, 70_000);
      expect(second.world.phase, `${weaponId} ${summary}`).toBe('Victory');
      expect(second.world.tick, `${weaponId} deterministic clear tick`).toBe(first.world.tick);
      expect(second.stages, `${weaponId} deterministic telemetry`).toEqual(first.stages);
      expect(second.finalHash, `${weaponId} deterministic final hash`).toBe(first.finalHash);
      expect(second.finalSerialized, `${weaponId} deterministic serialized state`).toEqual(first.finalSerialized);
    });
  }
});
