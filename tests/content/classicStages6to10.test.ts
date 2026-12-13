/**
 * Fire Sharker v0.7 — 1:1 Fire Shark (1990 Mega Drive) Classic Stages 6–10 (`W2-ClassicStages6to10`,
 * migrated off the v0.6 gate: weapon-bound aircraft, deterministic Refit Bay, pure Score, no airframes /
 * Salvage / legacy loadouts).
 *
 * Gates:
 *  1. Locked 1:1 Stage 6–10 table (display names, act indices, authentic 5-track YM2612 BGM cycle
 *     `bgm_classic_s1..5`, unique Classic bosses `boss_c6_super_bomber..boss_c10_mega_fortress`, exact
 *     `classicStageTotalScrollPx(sectorId)` spans, `[scroll_map, boss]` segment structure, and the §2.4 par
 *     weapon levels `6, 6, 6, 6, 6` for C6–C10), plus the v0.7 locked `bossHpMultBps` per boss stage.
 *  2. Strict tile-surface alignment: every ground unit spawns on `isClassicSolidLandTile(tile)` (with
 *     `col - 1..col + 1` solid land for `enemy_heavy_landship` & `enemy_destructible_hangar`), every naval
 *     unit (`surface === 'sea'`) spawns on `isClassicWaterTile(tile)` (with `col - 1..col + 1` water for
 *     `enemy_heavy_cruiser`), and any `enemy_destructible_bridge` spawns strictly on `BRIDGE` tile (`7`).
 *  3. Budget, brisk arcade HP, economy & set-piece invariants: fair `hpScaleBps` (`11_500..15_500`, balance-v5, zero
 *     bullet sponges even for Lv 3–5 Starter weapons, `10_000` exemptions on economy carriers), Stage 6
 *     `retrofit_crate` + Stage 8 `retrofit_crate` (exactly the `CLASSIC_REFIT_SCHEDULE.zeppelinAuthored`
 *     stages), socket-exact 2-turret mounts on every landship & cruiser, zero on-screen spline pop-in,
 *     `<= 120 px` max inter-spawn gap, 6–7 tracked squadrons (`medal_cache`), and 1 Elite Mini-Boss per
 *     stage with brisk par TTK.
 *  4. LIVE BOT CLEAR TEST: `baseline` bot clears `classic_s6 -> classic_s7 -> classic_s8 -> classic_s9 ->
 *     classic_s10 -> Victory` (`trueClear === true`) on both `wpn_spread` and `wpn_beam` with ZERO boss
 *     timeouts across `boss_c6_super_bomber..boss_c10_mega_fortress`, live per-tick tilemap + welded-turret
 *     verification, deterministic Refit Bay picks, and bit-identical determinism across 2 independent runs.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGES_6_TO_10 } from '@content/classic/classicStages6to10';
import {
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  classicStageTotalScrollPx,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import { BOSSES } from '@content/bosses';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CLASSIC_REFIT_SCHEDULE } from '@content/draftSchedule';
import { ENEMIES } from '@content/enemies';
import { BUILTIN_FLIGHT_PATHS, FLIGHT_PATH_IDS } from '@content/flightPaths';
import { CONTENT_REGISTRY } from '@content/registry';
import {
  getWeaponTier,
  type BossId,
  type ClassicSectorId,
  type ContentRegistry,
  type EnemyId,
  type ScrollMapSegmentDef,
  type ScrollSpawnEventDef,
  type SectorDef,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import type { DraftCommand } from '@content/v07SimTypes';
import { DEFAULT_BOSS_HP_MULT_BPS, FX_SCALE, MAX_WEAPON_LEVEL, PLAYFIELD_H_FX, PLAYFIELD_W_FX, SCROLL_BASE_FX, TICK_HZ } from '@sim/constants';
import { divTrunc, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { computeStateHash, createWorldState, serializeWorldState, type WorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createV07WorldInit, pickRefitOfferForBot } from '../sim/bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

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

// v0.8 R1: pods sit on the v0.8 hull rig sockets (`V8_UNIT_RIGS` linkedSockets).
const LANDSHIP_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -3_840 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;
const CRUISER_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -12_032 },
  { offsetXFx: 0, offsetYFx: 10_496 },
] as const;

const HEAVY_TURRETED_HULL_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>(['enemy_heavy_landship', 'enemy_heavy_cruiser']);
const WIDE_FOOTPRINT_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  'enemy_heavy_landship',
  'enemy_heavy_cruiser',
  'enemy_destructible_hangar',
  'enemy_destructible_bridge',
]);
const ECONOMY_HP = 10_000;
const BRIDGE_TILE = 7;
const MAX_INTER_SPAWN_GAP_PX = 120;
const MAX_TAIL_PX = 140;
const MAX_FIRST_SPAWN_PX = 48;
const MIN_HANGAR_SPACING_PX = 500;
const MINI_BOSS_SCROLL_BPS: readonly [number, number] = [6_500, 7_200];
const MAX_MINI_BOSS_TTK_SEC_LV3 = 8;
const MIN_MINI_BOSS_TTK_SEC_PAR = 1.1; // balance-v5: the Shrike ×1.15 fan (full point-blank hit) takes the C6 tank in 1.12 s

function scrollMapOf(sector: SectorDef<ClassicSectorId>): ScrollMapSegmentDef {
  const [first] = sector.segments;
  if (first === undefined || first.kind !== 'scroll_map') throw new Error(`${sector.id} missing scroll_map`);
  return first;
}

function eventsOf(sector: SectorDef<ClassicSectorId>): readonly ScrollSpawnEventDef[] {
  return scrollMapOf(sector).events;
}

function isSoloT0(ev: ScrollSpawnEventDef): boolean {
  return ev.coopOnly !== true && (ev.minThreatRank ?? 0) === 0;
}

function isExemptFromHpScale(enemyId: EnemyId): boolean {
  if (enemyId === 'enemy_retrofit_zeppelin') return true;
  const def = ENEMIES[enemyId];
  const drop = def.guaranteedDrop;
  if (drop === 'power' || drop === 'retrofit_crate' || drop === 'bomb' || drop === 'medal_cache') return true;
  return def.tags.includes('supply');
}

function memberScrollPx(ev: ScrollSpawnEventDef, i: number): number {
  return ev.atScrollPx + i * ev.spacingTicks;
}

function memberXFracBps(ev: ScrollSpawnEventDef, i: number): number {
  return Math.max(500, Math.min(9_500, ev.xFracBps + i * ev.xStepBps));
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
      expect(scrollMapOf(sector).totalScrollPx, exp.id).toBe(classicStageTotalScrollPx(exp.id));
      expect(CONTENT_REGISTRY.bosses[exp.bossId].id, exp.id).toBe(exp.bossId);
    }
    // Strictly escalating fair HP curve (never bullet sponges).
    for (let i = 1; i < EXPECTED.length; i++) {
      expect(EXPECTED[i]!.hpScaleBps).toBeGreaterThan(EXPECTED[i - 1]!.hpScaleBps);
      expect(EXPECTED[i]!.hpScaleBps).toBeLessThanOrEqual(20_000);
    }
    // §2.4 Classic par P-levels: C6–C10 all assume a MAX weapon before the boss.
    expect(EXPECTED.map((e) => e.parWeaponLevel)).toEqual([6, 6, 6, 6, 6]);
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
      const world = launchWorld(CONTENT_REGISTRY, 'wpn_spread');
      spawnBoss(world, exp.bossId, CONTENT_REGISTRY);
      const def = BOSSES[exp.bossId];
      let unfolded = 0;
      for (const part of def.parts) {
        if ((part.activeFromPhase ?? 0) > 0) continue;
        const slot = world.pools.enemies.find((e) => e.active && e.bossPartId === part.id);
        expect(slot, `${exp.id} ${part.id} unfolds`).toBeDefined();
        expect(slot!.maxHpSub, `${exp.id} ${part.id} stage-scaled HP`).toBe(scaleBps(part.maxHpSub, mult));
        unfolded += 1;
      }
      expect(unfolded, `${exp.id} phase-0 parts`).toBeGreaterThan(0);
    }
  });

  it('builds every stage from exactly [scroll_map, boss] with locked speeds, spans, boss ids, and integer coordinates', () => {
    for (const [i, exp] of EXPECTED.entries()) {
      const sector = STAGES[i]!;
      expect(sector.segments.map((s) => s.kind), exp.id).toEqual(['scroll_map', 'boss']);
      const map = scrollMapOf(sector);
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
    const counts = STAGES.map((sector) => eventsOf(sector).filter(isSoloT0).reduce((sum, ev) => sum + ev.count, 0));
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
        expect(ev.hpScaleBps, label).toBe(isExemptFromHpScale(ev.enemyId) ? ECONOMY_HP : exp.hpScaleBps);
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
      const anchors = eventsOf(STAGES[i]!).filter(isSoloT0).map((ev) => ev.atScrollPx);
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

/* ------------------------------------------------------------------ */
/* 4. Live baseline bot clear: Stages 6 -> 10 -> Mega-Fortress Victory */
/* ------------------------------------------------------------------ */

const overlayOrder: readonly ClassicSectorId[] = [...CLASSIC_SECTOR_ORDER];
const LAST_SECTOR_INDEX = overlayOrder.length - 1; // classic_s10 sits at campaign index 9
const STEP_OPTS = { maxSectorIndex: LAST_SECTOR_INDEX } as const;
const RUN_SEED = 20261207;
const MAX_RUN_TICKS = 90_000;
const EXPECTED_BOSSES: readonly BossId[] = EXPECTED.map((e) => e.bossId);
const ARRIVAL_P_ICONS = 2;

/** Classic S6 drop-in at Lv 5 with 2 P icons banked toward Lv 6 (the par MAX before the first boss). */
function launchWorld(registry: ContentRegistry, weaponId: WeaponId): WorldState {
  const init = createV07WorldInit({
    seed: RUN_SEED,
    sectorId: 'classic_s6',
    registry,
    weapons: [weaponId, null],
    startWeaponLevel: 5,
    maxSectorIndex: LAST_SECTOR_INDEX,
  });
  const world = createWorldState({ ...init, rules: { ...init.rules, maxWeaponLevel: MAX_WEAPON_LEVEL } });
  initSectorTimeline(world, 'classic_s6', 5, registry);
  world.players[0]!.pIconsInTier = ARRIVAL_P_ICONS;
  return world;
}

interface StageTelemetry {
  readonly sectorId: ClassicSectorId;
  readonly startTick: number;
  readonly clearTick: number;
  readonly bossSpawnTick: number;
  readonly bossId: BossId | null;
  readonly bossDefeated: boolean;
  readonly bossTimedOut: boolean;
  readonly stageSpawns: number;
  readonly groundSpawns: number;
  readonly splineSpawns: number;
  readonly linkedTurretsWelded: number;
  readonly miniBossKilled: number;
  readonly miniBossEscaped: number;
}

class LiveObserver {
  private readonly seen = new Set<number>();
  private readonly miniBoss = new Map<number, { enemyId: string; entered: boolean; offscreen: boolean }>();
  stageSpawns = 0;
  groundSpawns = 0;
  splineSpawns = 0;
  linkedTurretsWelded = 0;
  miniBossKilled = 0;
  miniBossEscaped = 0;

  resetStage(): void {
    this.stageSpawns = 0;
    this.groundSpawns = 0;
    this.splineSpawns = 0;
    this.linkedTurretsWelded = 0;
    this.miniBossKilled = 0;
    this.miniBossEscaped = 0;
    this.miniBoss.clear();
  }

  observe(world: WorldState, registry: ContentRegistry): void {
    const pool = world.pools.enemies;
    const sectorId = world.timeline.sectorId as ClassicSectorId;
    const scrollPx = divTrunc(world.timeline.segmentScrollPxFx, FX_SCALE);
    const liveMiniBosses = new Set<number>();
    const liveByUid = new Map<number, (typeof pool)[number]>();
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i]!;
      if (e.active) liveByUid.set(e.uid, e);
    }

    for (let i = 0; i < pool.length; i++) {
      const e = pool[i]!;
      if (!e.active || e.bossPartId !== null) continue;
      if (e.isMiniBoss) {
        liveMiniBosses.add(e.uid);
        const record = this.miniBoss.get(e.uid) ?? { enemyId: e.enemyId ?? '?', entered: false, offscreen: false };
        if (e.y >= 0 && e.y <= PLAYFIELD_H_FX) record.entered = true;
        if (record.entered && (e.y < 0 || e.y > PLAYFIELD_H_FX)) record.offscreen = true;
        this.miniBoss.set(e.uid, record);
      }
      if (e.parentEnemyUid >= 0) {
        const parent = liveByUid.get(e.parentEnemyUid);
        if (parent === undefined) throw new Error(`tick ${world.tick} ${sectorId}: orphaned linked turret pod ${e.uid}`);
        if (e.x !== parent.x + e.mountOffsetXFx || e.y !== parent.y + e.mountOffsetYFx) {
          throw new Error(`tick ${world.tick} ${sectorId}: linked turret pod ${e.uid} drifted from hull ${parent.uid}`);
        }
        if (!this.seen.has(e.uid)) {
          this.seen.add(e.uid);
          this.linkedTurretsWelded += 1;
        }
        continue;
      }
      if (this.seen.has(e.uid)) continue;
      this.seen.add(e.uid);
      this.stageSpawns += 1;
      if (e.enemyId === null || !(e.enemyId in registry.enemies)) throw new Error(`tick ${world.tick}: unknown EnemyId ${e.enemyId}`);
      const def = registry.enemies[e.enemyId!];
      const where = `tick ${world.tick} ${sectorId} ${e.enemyId} uid ${e.uid} (x=${e.x}, y=${e.y})`;
      if (def.layer === 'ground') {
        this.groundSpawns += 1;
        if (world.timeline.segmentKind !== 'scroll_map') throw new Error(`${where}: ground spawn outside a scroll_map`);
        const atScrollPx = scrollPx - divTrunc(e.y, FX_SCALE);
        const xFracBps = divTrunc(e.x * 10_000, PLAYFIELD_W_FX);
        const lanes = WIDE_FOOTPRINT_IDS.has(e.enemyId) ? [xFracBps - 500, xFracBps, xFracBps + 500] : [xFracBps];
        for (const lane of lanes) {
          const tile = classicTileAtScroll(sectorId, lane, atScrollPx);
          const ok =
            e.enemyId === 'enemy_destructible_bridge'
              ? tile === BRIDGE_TILE
              : def.surface === 'sea'
                ? isClassicWaterTile(tile)
                : isClassicSolidLandTile(tile);
          if (!ok) throw new Error(`${where}: ground spawn on tile ${tile} (lane=${lane}, atScrollPx=${atScrollPx}, surface=${def.surface ?? 'land'})`);
        }
      } else if (e.path === 'spline') {
        this.splineSpawns += 1;
        const onScreen = e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX;
        if (onScreen) throw new Error(`${where}: spline member popped in on-screen`);
      }
    }
    for (const [uid, record] of this.miniBoss) {
      if (liveMiniBosses.has(uid)) continue;
      if (record.offscreen) this.miniBossEscaped += 1;
      else this.miniBossKilled += 1;
      this.miniBoss.delete(uid);
    }
  }
}

interface CampaignResult {
  readonly world: WorldState;
  readonly stages: readonly StageTelemetry[];
  readonly draftCommands: readonly DraftCommand[];
  readonly deaths: number;
  readonly finalWeaponLevel: number;
}

function runCampaign(registry: ContentRegistry, weaponId: WeaponId): CampaignResult {
  const world = launchWorld(registry, weaponId);
  const observer = new LiveObserver();
  const draftCommands: DraftCommand[] = [];
  const stages: StageTelemetry[] = [];
  let current: { sectorId: ClassicSectorId; startTick: number; bossSpawnTick: number; bossId: BossId | null; bossDefeated: boolean; bossTimedOut: boolean } = {
    sectorId: 'classic_s6',
    startTick: 0,
    bossSpawnTick: -1,
    bossId: null,
    bossDefeated: false,
    bossTimedOut: false,
  };
  observer.resetStage();
  const settle = (tick: number): void => {
    stages.push({
      sectorId: current.sectorId,
      startTick: current.startTick,
      clearTick: tick,
      bossSpawnTick: current.bossSpawnTick,
      bossId: current.bossId,
      bossDefeated: current.bossDefeated,
      bossTimedOut: current.bossTimedOut,
      stageSpawns: observer.stageSpawns,
      groundSpawns: observer.groundSpawns,
      splineSpawns: observer.splineSpawns,
      linkedTurretsWelded: observer.linkedTurretsWelded,
      miniBossKilled: observer.miniBossKilled,
      miniBossEscaped: observer.miniBossEscaped,
    });
  };
  for (let guard = 0; guard < MAX_RUN_TICKS && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RefitOffer') {
      // Deterministic Refit Bay (C6/C8 Overhaul, C7/C9 Module + each Zeppelin crate): pick card 0, SWAP when full.
      const applied = pickRefitOfferForBot(world, registry);
      if (applied.length === 0) break;
      draftCommands.push(...applied);
      continue;
    }
    if (world.phase !== 'Playing') break;
    const prevSectorIndex = world.timeline.sectorIndex;
    stepWorld(world, campaignBotInput('baseline', world, 0, 0, registry), 0, registry, STEP_OPTS);
    if (current.bossSpawnTick < 0 && world.boss.active) {
      current.bossSpawnTick = world.tick;
      if (world.boss.bossId === null) throw new Error(`active boss without an id in ${current.sectorId}`);
      current.bossId = world.boss.bossId;
    }
    if (world.boss.defeated || world.boss.timedOut) {
      current.bossDefeated = world.boss.defeated;
      current.bossTimedOut = world.boss.timedOut;
    }
    if (world.timeline.sectorIndex !== prevSectorIndex) {
      settle(world.tick);
      const nextId = world.timeline.sectorId as ClassicSectorId;
      if (!(STAGE_IDS as readonly string[]).includes(nextId)) throw new Error(`Classic campaign left the overlay into ${nextId}`);
      current = { sectorId: nextId, startTick: world.tick, bossSpawnTick: -1, bossId: null, bossDefeated: false, bossTimedOut: false };
      observer.resetStage();
    }
    observer.observe(world, registry);
  }
  settle(world.tick);
  return {
    world,
    stages,
    draftCommands,
    deaths: world.players[0]!.stats.deaths,
    finalWeaponLevel: world.players[0]!.weaponLevel,
  };
}

describe('W2-ClassicStages6to10 — live baseline bot: classic_s6 -> classic_s10 -> Victory', () => {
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

  for (const weaponId of ['wpn_spread', 'wpn_beam'] as const) {
    it(`baseline ${weaponId} clears classic_s6..classic_s10 & boss_c6_super_bomber..boss_c10_mega_fortress with ZERO timeouts -> trueClear Victory`, { timeout: 600_000 }, () => {
      const first = runCampaign(registry, weaponId);
      const label = (r: CampaignResult): string =>
        r.stages
          .map(
            (s) =>
              `${s.sectorId}:${s.clearTick - s.startTick}t(boss=${s.bossId}@${s.clearTick - s.bossSpawnTick}t,def=${s.bossDefeated},to=${s.bossTimedOut},spawns=${s.stageSpawns},mb=${s.miniBossKilled}/${s.miniBossEscaped})`,
          )
          .join(', ');
      expect(first.world.phase, `${weaponId} [${label(first)}]`).toBe('Victory');
      expect(first.stages.map((s) => s.sectorId), weaponId).toEqual([...STAGE_IDS]);
      expect(first.world.timeline.sectorIndex, weaponId).toBe(LAST_SECTOR_INDEX);
      expect(first.world.timeline.sectorId, weaponId).toBe('classic_s10');
      expect(first.world.boss.defeated, weaponId).toBe(true);
      expect(first.world.boss.timedOut, weaponId).toBe(false);
      expect(first.world.economy.trueClear, weaponId).toBe(true);
      expect(first.world.boss.bossId, weaponId).toBe('boss_c10_mega_fortress');
      for (const [i, s] of first.stages.entries()) {
        expect(s.bossId, `${weaponId} ${s.sectorId} boss id`).toBe(EXPECTED_BOSSES[i]);
        expect(s.bossDefeated, `${weaponId} ${s.sectorId} boss defeated`).toBe(true);
        expect(s.bossTimedOut, `${weaponId} ${s.sectorId} zero timeout`).toBe(false);
        expect(s.bossSpawnTick, `${weaponId} ${s.sectorId} boss spawned`).toBeGreaterThan(s.startTick);
        expect(s.stageSpawns, `${weaponId} ${s.sectorId} live spawns`).toBeGreaterThan(100);
        expect(s.groundSpawns, `${weaponId} ${s.sectorId} live ground spawns`).toBeGreaterThan(15);
        expect(s.splineSpawns, `${weaponId} ${s.sectorId} live spline spawns`).toBeGreaterThan(60);
        expect(s.linkedTurretsWelded, `${weaponId} ${s.sectorId} welded turret pods`).toBe(4);
        expect(s.miniBossKilled, `${weaponId} ${s.sectorId} elite mini-boss killed`).toBe(1);
        expect(s.miniBossEscaped, `${weaponId} ${s.sectorId} elite mini-boss escaped`).toBe(0);
      }
      expect(first.world.players[0]!.status, weaponId).toBe('Alive');
      expect(first.finalWeaponLevel, `${weaponId} reached Lv 6`).toBe(6);
      expect(first.world.players[0]!.weaponId, `${weaponId} weapon-bound aircraft`).toBe(weaponId);
      expect(first.world.economy.score, `${weaponId} pure Score banked`).toBeGreaterThan(0);
      // C6 Overhaul, C7 Module, C8 Overhaul (+ crate), C9 Module: every post-stage Refit Bay resolved.
      expect(first.draftCommands.length, `${weaponId} post-stage & zeppelin drafts`).toBeGreaterThanOrEqual(4);

      // Bit-identical determinism across 2 independent runs.
      const second = runCampaign(registry, weaponId);
      expect(second.world.phase, weaponId).toBe('Victory');
      expect(second.world.tick, weaponId).toBe(first.world.tick);
      expect(second.stages, weaponId).toEqual(first.stages);
      expect(second.draftCommands, weaponId).toEqual(first.draftCommands);
      expect(second.deaths, weaponId).toBe(first.deaths);
      expect(computeStateHash(second.world), weaponId).toBe(computeStateHash(first.world));
      expect(serializeWorldState(second.world), weaponId).toEqual(serializeWorldState(first.world));

      console.log(
        `[W2-ClassicStages6to10] ${weaponId}: ${first.stages.map((s) => `${s.sectorId} ${s.clearTick - s.startTick}t (${s.bossId} ${s.clearTick - s.bossSpawnTick}t)`).join(' | ')}; total ${first.world.tick}t; deaths ${first.deaths}; Lv ${first.finalWeaponLevel}`,
      );
    });
  }
});
