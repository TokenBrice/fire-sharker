/**
 * Wave 2C-Builder — Clean-room Classic 10-Stage Fire Shark campaign builder.
 *
 * The synthetic suite builds a `ParsedFireSharkRom` in memory (zero copyrighted bytes in git) and checks
 * the derived overlay: 10 `[scroll_map, boss]` sectors, 20 x N landmark tilemaps, 768 `custom:N` splines,
 * ROM-property enemy mapping, heavy multi-turret set pieces, squadron formations, the balanced Fire Sharker
 * economy (16 P-icons / 3 Zeppelins / strictly 3 Bomb Depots), a deterministic overlay hash, and an
 * untouched base registry. The live test only runs when the player's own ROM is present locally.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_BOSS_ENTRY_TICKS,
  CLASSIC_BUILDER_VERSION,
  CLASSIC_HP_SCALE_BPS,
  CLASSIC_SCROLL_ROW_PX,
  CLASSIC_SCROLL_SPEED_FX,
  CLASSIC_SECTOR_ORDER,
  CLASSIC_STAGE_META,
  CLASSIC_TOTAL_SCROLL_PX,
  TILEMAP_ROW_HEIGHT_PX,
  buildClassicCampaignRegistry,
  computeClassicContentHash,
} from '../../src/content/romImport/classicCampaignBuilder';
import {
  STAGE_SCROLL_ROWS,
  parseFireSharkRom,
  type ParsedFireSharkRom,
  type ParsedRomEnemyClass,
  type ParsedRomSpawn,
  type ParsedRomSpline,
} from '../../src/content/romImport/fireSharkRomParser';
import { extractRomFromBytes } from '../../src/content/romImport/zipReader';
import { CONTENT_HASH, CONTENT_REGISTRY } from '../../src/content/registry';
import type {
  BossSegmentDef,
  ClassicSectorId,
  ContentRegistry,
  EnemyId,
  ScrollMapSegmentDef,
  ScrollSpawnEventDef,
  SectorDef,
  SectorId,
} from '../../src/content/types';

const LOCAL_ROM = process.env.FIRE_SHARK_ROM_PATH ?? '/home/ahirice/Downloads/Fire Shark (Europe).zip';
const hasLocalRom = existsSync(LOCAL_ROM);

const STAGE_COUNT = 10;
const STAGE_METATILE_ROWS = 384;
const ENEMY_CLASS_COUNT = 70;
const SPLINE_COUNT = 768;
const EMPTY_SPLINE_PERIOD = 4;
const ZERO_DURATION_SPLINE = 7;
/** Bomber flock class used for the formation tests (hp 2, slow -> torpedo bomber). */
const FLOCK_CLASS = 47;
const HEAVY_CLASS_MIN = 0x40;
/** Peak heavy encounter: latest inside the mid-stage band, so it becomes the Mini-Boss. */
const BAND_HEAVY_ROW = 540;
const BAND_HEAVY_PATH = 201;
const WATER_BIOME: SectorId = 'sec_2_azure_armada';
const SKY_BIOME: SectorId = 'sec_6_sky_citadel';
const MINI_BOSS_HP_SCALE_BPS = 20_000;
const ECONOMY_EVENTS_PER_STAGE: readonly number[] = [2, 3, 3, 2, 3, 3, 2, 3, 1, 0];
/** 10 ground + 21 air + 6 surviving heavies (the same-row duplicate hull collapses). */
const ROM_EVENTS_PER_STAGE = 37;
/** 39 records per stage, including the pathless marker and the duplicate hull the builder drops. */
const SPAWNS_PER_STAGE = 39;
/** Rows of the flying fortresses (outside the peak band) in every stage. */
const FLYING_HEAVY_ROWS: readonly number[] = [200, 700];
const CUSTOM_ID = /^custom:(\d+)$/;
const ECONOMY_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>(['enemy_red_blimp', 'enemy_retrofit_zeppelin', 'enemy_bomb_depot']);
const HEAVY_HULL_IDS: ReadonlySet<EnemyId> = new Set<EnemyId>(['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_super_bomber']);
/** Socket-exact bow/stern barbette mounts (logical px x 256) matching the baked heavy hull sockets. */
const LANDSHIP_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -1_536 },
  { offsetXFx: 0, offsetYFx: 1_280 },
] as const;
const CRUISER_MOUNTS = [
  { offsetXFx: 0, offsetYFx: -3_712 },
  { offsetXFx: 0, offsetYFx: 2_816 },
] as const;

function syntheticEnemyClasses(): ParsedRomEnemyClass[] {
  const classes: ParsedRomEnemyClass[] = [];
  for (let enemyClass = 0; enemyClass < ENEMY_CLASS_COUNT; enemyClass++) {
    classes.push({
      enemyClass,
      hpWord: enemyClass === 60 ? 0x10 : enemyClass === 6 ? 0 : enemyClass % 5,
      flagsWord: 0x8000,
      // Class 6 is a static emplacement; the rest alternate fast / slow flyers.
      speedWord: enemyClass === 6 ? 0 : enemyClass % 2 === 0 ? 24_576 : 8_192,
    });
  }
  return classes;
}

function syntheticSplines(): ParsedRomSpline[] {
  const splines: ParsedRomSpline[] = [];
  for (let index = 0; index < SPLINE_COUNT; index++) {
    let steps: ParsedRomSpline['steps'];
    if (index % EMPTY_SPLINE_PERIOD === 0) steps = [];
    else if (index === ZERO_DURATION_SPLINE) steps = [{ angle1024: 256, durationTicks: 0, fireActive: true, pause: false }];
    else {
      steps = [
        { angle1024: 256, durationTicks: 48, fireActive: true, pause: false },
        { angle1024: 512, durationTicks: 24, fireActive: false, pause: true },
      ];
    }
    splines.push({ index, x0Px: index % 270, y0Px: index % 2 === 0 ? -20 : 30, steps });
  }
  return splines;
}

const GROUND_CLASSES: readonly number[] = [0, 3, 4, 1, 2, 6, 7, 8, 9, 5];

/** Expected scrolling-layer mapping per ground slot, split by land / water biome. */
const GROUND_EXPECTED_LAND: readonly EnemyId[] = [
  'enemy_destructible_bridge', // 0: hp 0 structure
  'enemy_heavy_tank', // 1: hp 3 mobile
  'enemy_shutter_bunker', // 2: hp 4 mobile
  'enemy_destructible_hangar', // 3: hp 1 structure
  'enemy_light_tank', // 4: hp 2 mobile
  'enemy_aa_turret', // 5: hp 0 static
  'enemy_destructible_hangar', // 6: hp 2 structure
  'enemy_heavy_tank', // 7: hp 3 mobile
  'enemy_shutter_bunker', // 8: hp 4 mobile
  'enemy_destructible_bridge', // 9: hp 0 structure
];
const GROUND_EXPECTED_WATER: readonly EnemyId[] = [
  'enemy_destructible_bridge',
  'enemy_destroyer',
  'enemy_destroyer',
  'enemy_destructible_hangar',
  'enemy_gunboat',
  'enemy_gunboat',
  'enemy_destructible_hangar',
  'enemy_destroyer',
  'enemy_destroyer',
  'enemy_destructible_bridge',
];

/** Air ladder samples: (class, expected id) — every rung of hp x speed. */
const AIR_LADDER: readonly (readonly [number, EnemyId])[] = [
  [0, 'enemy_scout_fighter'], // hp 0 fast
  [6, 'enemy_slag_minelayer'], // hp 0 slow (static class)
  [2, 'enemy_flank_interceptor'], // hp 2 fast
  [1, 'enemy_torpedo_bomber'], // hp 1 slow
  [48, 'enemy_carrier_ace'], // hp 3 fast
  [3, 'enemy_missile_corvette'], // hp 3 slow
  [4, 'enemy_mirage_ace'], // hp 4 fast
  [39, 'enemy_heavy_gunship'], // hp 4 slow
];

function syntheticSpawns(): ParsedRomSpawn[] {
  const spawns: ParsedRomSpawn[] = [];
  const ground = (stageIndex: number, row: number, enemyClass: number, subType: number, groundXRaw: number): void => {
    spawns.push({ scrollRow: stageIndex * STAGE_SCROLL_ROWS + row, col: 0, enemyClass, subType, isGround: true, groundXRaw, pathIndex: -1, stageIndex });
  };
  const air = (stageIndex: number, row: number, enemyClass: number, pathIndex: number): void => {
    spawns.push({ scrollRow: stageIndex * STAGE_SCROLL_ROWS + row, col: 5, enemyClass, subType: 0, isGround: false, groundXRaw: 0, pathIndex, stageIndex });
  };
  for (let stageIndex = 0; stageIndex < STAGE_COUNT; stageIndex++) {
    // Scrolling layer: ten ladder slots (structures on every third slot, static class 6, clamped x).
    // Sub-type 200 marks a landmark on slots 0/3/6/9; the rest exercise the vehicle ladder.
    for (let i = 0; i < GROUND_CLASSES.length; i++) {
      ground(stageIndex, 40 + i * 20, GROUND_CLASSES[i]!, i % 3 === 0 ? 200 : 88, i * 40);
    }
    // Pathless air record: a ROM stage marker that must never spawn an enemy.
    air(stageIndex, 64, 0, -1);
    // Squadron A: five identical biplanes 4 rows apart -> one shared formation.
    for (let i = 0; i < 5; i++) air(stageIndex, 100 + i * 4, FLOCK_CLASS, 74);
    // Lone follower on its own path -> no formation.
    air(stageIndex, 300, FLOCK_CLASS, 75);
    // Empty spline slot -> straight entry from the hardware x, never a dangling `custom:N`.
    air(stageIndex, 320, FLOCK_CLASS, EMPTY_SPLINE_PERIOD * 20);
    // Zero-duration leg survives as a 1-tick spline step.
    air(stageIndex, 330, FLOCK_CLASS, ZERO_DURATION_SPLINE);
    // Air ladder samples (distinct classes -> never grouped; paths 81..83 all carry legs).
    for (const [enemyClass] of AIR_LADDER) air(stageIndex, 340 + (enemyClass % 8), enemyClass, 81 + (enemyClass % 3));
    // Squadron B: a pair 6 rows apart -> one shared formation.
    air(stageIndex, 500, FLOCK_CLASS, 78);
    air(stageIndex, 506, FLOCK_CLASS, 78);
    // Squadron C: a 40-row gap splits the run into a lone spawn and a tail pair.
    air(stageIndex, 600, FLOCK_CLASS, 79);
    air(stageIndex, 640, FLOCK_CLASS, 79);
    air(stageIndex, 644, FLOCK_CLASS, 79);
    // Heavies: in-band class >= 0x40 (the peak), a same-row duplicate hull, a second in-band vehicle,
    // an in-band HP-word heavy below the peak, and two out-of-band flying fortresses.
    air(stageIndex, BAND_HEAVY_ROW, HEAVY_CLASS_MIN + 4, BAND_HEAVY_PATH);
    air(stageIndex, BAND_HEAVY_ROW, HEAVY_CLASS_MIN + 5, BAND_HEAVY_PATH);
    air(stageIndex, 500, HEAVY_CLASS_MIN + 2, 202);
    air(stageIndex, 520, 60, 203);
    // Ground-layer set-piece class: an armored vehicle at its metatile x, never a flyer.
    ground(stageIndex, 480, HEAVY_CLASS_MIN + 6, 0, 160);
    air(stageIndex, 200, HEAVY_CLASS_MIN + 1, 206);
    air(stageIndex, 700, HEAVY_CLASS_MIN + 3, 207);
  }
  // The ROM table is sorted by scroll row; keep that invariant.
  spawns.sort((a, b) => a.scrollRow - b.scrollRow || a.enemyClass - b.enemyClass);
  return spawns;
}

function syntheticStages(): ParsedFireSharkRom['stages'] {
  return Array.from({ length: STAGE_COUNT }, (_, stageIndex) => {
    const startRow = stageIndex * STAGE_METATILE_ROWS;
    // A full 384-row (20 x 16-tile column) metatile map per stage: 384 x 12 px = the 4_608 px scroll span.
    const rowCount = STAGE_METATILE_ROWS;
    const tiles = new Uint8Array(rowCount * 20);
    for (let i = 0; i < tiles.length; i++) tiles[i] = (stageIndex + (i % 7)) | (i % 2 ? 0x80 : 0);
    return { stageIndex, biomeName: `Synthetic ${stageIndex}`, startRow, rowCount, scrollRowStart: stageIndex * STAGE_SCROLL_ROWS, tiles };
  });
}

/** Freezes every plain object/array so any mutation inside the builder throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value) && !ArrayBuffer.isView(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function syntheticParsedRom(romHash = 'deadbeef'): ParsedFireSharkRom {
  return deepFreeze({
    schemaVersion: 1,
    romTitle: 'FIRE SHARK',
    romDomesticTitle: 'SAME! SAME! SAME!',
    romSerial: 'GM T-00000 -00',
    romChecksum: 0x1234,
    romHash,
    byteLength: 524_288,
    biomeTriggers: [],
    enemyClasses: syntheticEnemyClasses(),
    splines: syntheticSplines(),
    spawns: syntheticSpawns(),
    stages: syntheticStages(),
  } as ParsedFireSharkRom);
}

function scrollMapOf(sector: SectorDef<ClassicSectorId>): ScrollMapSegmentDef {
  const [first] = sector.segments;
  if (first === undefined || first.kind !== 'scroll_map') throw new Error(`${sector.id} missing scroll_map`);
  return first;
}

function bossOf(sector: SectorDef<ClassicSectorId>): BossSegmentDef {
  const boss = sector.segments[1];
  if (boss === undefined || boss.kind !== 'boss') throw new Error(`${sector.id} missing boss`);
  return boss;
}

function eventsOf(registry: ContentRegistry, sectorId: ClassicSectorId): readonly ScrollSpawnEventDef[] {
  return scrollMapOf(registry.classicSectors![sectorId]).events;
}

function rowOf(event: ScrollSpawnEventDef): number {
  return event.atScrollPx / CLASSIC_SCROLL_ROW_PX;
}

describe('classic campaign builder — stage identity', () => {
  it('locks the 10-stage order, names, biomes, OST tracks and boss rematch arc', () => {
    expect(CLASSIC_SECTOR_ORDER).toEqual([
      'classic_s1', 'classic_s2', 'classic_s3', 'classic_s4', 'classic_s5',
      'classic_s6', 'classic_s7', 'classic_s8', 'classic_s9', 'classic_s10',
    ]);
    expect(CLASSIC_STAGE_META.map((m) => m.sectorId)).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(CLASSIC_STAGE_META.map((m) => [m.displayName, m.biomeId, m.trackId, m.bossId])).toEqual([
      ['COASTAL AIRFIELD', 'sec_1_emerald_foothills', 'bgm_sector1', 'boss_s1_colossus'],
      ['SCORCHED CANYON', 'sec_4_scorched_dune', 'bgm_sector4', 'boss_s2_dreadnought'],
      ['AZURE ARMADA', 'sec_2_azure_armada', 'bgm_sector2', 'boss_s3_rail_fortress'],
      ['ARMORED HIGHWAY', 'sec_3_foundry_rail', 'bgm_sector3', 'boss_s4_twin_leviathan'],
      ['JUNGLE RIVERFRONT', 'sec_1_emerald_foothills', 'bgm_sector1', 'boss_s2_dreadnought'],
      ['IRON HARBOR', 'sec_2_azure_armada', 'bgm_sector2', 'boss_s3_rail_fortress'],
      ['FROZEN AIRBASE', 'sec_5_frostbound_perimeter', 'bgm_sector5', 'boss_s5_cryo_carrier'],
      ['FOUNDRY CITADEL', 'sec_3_foundry_rail', 'bgm_sector3', 'boss_s4_twin_leviathan'],
      ['DREADNOUGHT FLEET', 'sec_2_azure_armada', 'bgm_sector2', 'boss_s5_cryo_carrier'],
      ['SKY FORTRESS', 'sec_6_sky_citadel', 'bgm_sector6', 'boss_s6_otakebi'],
    ]);
    expect(new Set(CLASSIC_STAGE_META.map((m) => m.bossId)).size).toBe(6);
    for (const meta of CLASSIC_STAGE_META) {
      expect(CONTENT_REGISTRY.bosses[meta.bossId].id).toBe(meta.bossId);
      expect(CONTENT_REGISTRY.sectors[meta.biomeId].id).toBe(meta.biomeId);
    }
  });

  it('paces each stage at ~76 s: 768 rows x 6 px = 4_608 px at SCROLL_BASE_FX', () => {
    expect(CLASSIC_SCROLL_ROW_PX).toBe(6);
    expect(CLASSIC_TOTAL_SCROLL_PX).toBe(4_608);
    // One metatile row spans exactly two ROM scroll rows: spawns and landmarks scroll at 1:1 speed.
    expect(TILEMAP_ROW_HEIGHT_PX).toBe(2 * CLASSIC_SCROLL_ROW_PX);
    expect(STAGE_METATILE_ROWS * TILEMAP_ROW_HEIGHT_PX).toBe(CLASSIC_TOTAL_SCROLL_PX);
    expect(CLASSIC_BUILDER_VERSION).toBe(2);
    expect(CLASSIC_SCROLL_SPEED_FX).toBe(256);
    expect(CLASSIC_BOSS_ENTRY_TICKS).toBe(120);
    expect(CLASSIC_HP_SCALE_BPS).toHaveLength(10);
    expect(CLASSIC_HP_SCALE_BPS[0]).toBe(9_500);
    expect(CLASSIC_HP_SCALE_BPS[9]).toBe(16_000);
    for (let i = 1; i < CLASSIC_HP_SCALE_BPS.length; i++) {
      expect(CLASSIC_HP_SCALE_BPS[i]!).toBeGreaterThan(CLASSIC_HP_SCALE_BPS[i - 1]!);
      expect(Number.isInteger(CLASSIC_HP_SCALE_BPS[i])).toBe(true);
    }
  });
});

describe('classic campaign builder — derived overlay', () => {
  const parsed = syntheticParsedRom();
  const registry = buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY);

  it('exposes all 10 classic sectors with [scroll_map, boss] segments and the locked boss ids', () => {
    expect(registry.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(Object.keys(registry.classicSectors!)).toEqual([...CLASSIC_SECTOR_ORDER]);
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const sector = registry.classicSectors![sectorId];
      const meta = CLASSIC_STAGE_META[stageIndex]!;
      expect(sector.id).toBe(sectorId);
      expect(sector.index).toBe(stageIndex);
      expect(sector.displayName).toBe(meta.displayName);
      expect(sector.actLabel).toBe(`CLASSIC // STAGE ${stageIndex + 1 < 10 ? '0' : ''}${stageIndex + 1}`);
      expect(sector.trackId).toBe(meta.trackId);
      expect(sector.bossId).toBe(meta.bossId);
      expect(sector.segments.map((s) => s.kind)).toEqual(['scroll_map', 'boss']);
      const scrollMap = scrollMapOf(sector);
      expect(scrollMap.index).toBe(0);
      expect(scrollMap.totalScrollPx).toBe(CLASSIC_TOTAL_SCROLL_PX);
      expect(scrollMap.scrollSpeedFx).toBe(CLASSIC_SCROLL_SPEED_FX);
      expect(scrollMap.events).toHaveLength(ROM_EVENTS_PER_STAGE + ECONOMY_EVENTS_PER_STAGE[stageIndex]!);
      expect(bossOf(sector)).toEqual({ kind: 'boss', index: 1, bossId: meta.bossId, entryTicks: 120 });
      expect(sector.clearNoHitBonusSalvage).toBe(10);
      expect(sector.clearXpReward).toBe(120 + stageIndex * 20);
    });
    // Boss themes follow the core sector conventions: Otakebi, Act II leviathan/dreadnought, otherwise boss1.
    expect(CLASSIC_SECTOR_ORDER.map((id) => registry.classicSectors![id].bossTrackId)).toEqual([
      'bgm_boss1', 'bgm_boss_act', 'bgm_boss1', 'bgm_boss_act', 'bgm_boss_act',
      'bgm_boss1', 'bgm_boss1', 'bgm_boss_act', 'bgm_boss1', 'bgm_boss_otakebi',
    ]);
    // Act structure: 4 debuts / 3 rematches / 3-stage finale with the core salvage multipliers.
    expect(CLASSIC_SECTOR_ORDER.map((id) => [registry.classicSectors![id].actIndex, registry.classicSectors![id].actSalvageBps, registry.classicSectors![id].techTier])).toEqual([
      [1, 10_000, 1], [1, 10_000, 1], [1, 10_000, 1], [1, 10_000, 1],
      [2, 13_000, 2], [2, 13_000, 2], [2, 13_000, 2],
      [3, 16_000, 3], [3, 16_000, 3], [3, 16_000, 3],
    ]);
  });

  it('carries a valid 20 x N landmark tilemap per stage painted with the stage biome, spanning the full scroll map 1:1', () => {
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const sector = registry.classicSectors![sectorId];
      const stage = parsed.stages[stageIndex]!;
      expect(sector.tilemap).toEqual({
        cols: 20,
        rows: stage.rowCount,
        tiles: stage.tiles,
        rowHeightPx: TILEMAP_ROW_HEIGHT_PX,
        biomeId: CLASSIC_STAGE_META[stageIndex]!.biomeId,
      });
      expect(sector.tilemap!.tiles).toHaveLength(stage.rowCount * 20);
      expect(sector.tilemap!.tiles.every((t) => (t & 0x7f) <= 16)).toBe(true);
      // Landmark rows and ROM scroll rows advance together across the whole stage.
      expect(sector.tilemap!.rowHeightPx).toBe(12);
      expect(sector.tilemap!.rows * sector.tilemap!.rowHeightPx).toBe(scrollMapOf(sector).totalScrollPx);
    });
    expect(registry.classicSectors!.classic_s10.tilemap!.rows).toBe(384);
    // The real ROM's tilemap ends one row short (3_839 rows over 10 x 384): the truncated final
    // stage keeps its parsed row count and misses the span by exactly one 12 px row.
    const truncated = syntheticParsedRom();
    const tail = truncated.stages[9]!;
    const truncatedRegistry = buildClassicCampaignRegistry(
      deepFreeze({ ...truncated, stages: truncated.stages.map((s, i) => (i === 9 ? { ...s, rowCount: 383, tiles: tail.tiles.slice(0, 383 * 20) } : s)) }),
      CONTENT_REGISTRY,
    );
    const tailTilemap = truncatedRegistry.classicSectors!.classic_s10.tilemap!;
    expect(tailTilemap.rows).toBe(383);
    expect(tailTilemap.tiles).toHaveLength(383 * 20);
    expect(CLASSIC_TOTAL_SCROLL_PX - tailTilemap.rows * tailTilemap.rowHeightPx).toBe(TILEMAP_ROW_HEIGHT_PX);
  });

  it('converts all 768 splines into custom:N flight paths shared by every sector', () => {
    const paths = registry.classicSectors!.classic_s1.customFlightPaths!;
    expect(paths).toHaveLength(SPLINE_COUNT);
    paths.forEach((path, index) => {
      const spline = parsed.splines[index]!;
      expect(path.id).toBe(`custom:${index}`);
      expect(path.startXFx).toBe(spline.x0Px * 256);
      expect(path.startYFx).toBe(spline.y0Px * 256);
      expect(path.steps).toHaveLength(spline.steps.length);
      for (const step of path.steps) {
        expect(step.durationTicks).toBeGreaterThanOrEqual(1);
        expect(Number.isInteger(step.durationTicks)).toBe(true);
        expect(step.speedBps).toBeUndefined();
      }
    });
    expect(paths[ZERO_DURATION_SPLINE]!.steps[0]!.durationTicks).toBe(1);
    expect(paths[74]!.steps).toEqual(parsed.splines[74]!.steps);
    expect(paths[0]!.steps).toEqual([]);
    for (const sectorId of CLASSIC_SECTOR_ORDER) {
      expect(registry.classicSectors![sectorId].customFlightPaths).toBe(paths);
    }
  });

  it('maps scroll rows onto 6 px scroll distances inside the stage, sorted and in range', () => {
    CLASSIC_SECTOR_ORDER.forEach((sectorId) => {
      const events = eventsOf(registry, sectorId);
      for (let i = 1; i < events.length; i++) expect(events[i]!.atScrollPx).toBeGreaterThanOrEqual(events[i - 1]!.atScrollPx);
      for (const event of events) {
        expect(event.atScrollPx).toBeGreaterThanOrEqual(0);
        expect(event.atScrollPx).toBeLessThan(CLASSIC_TOTAL_SCROLL_PX);
        expect(event.atScrollPx % CLASSIC_SCROLL_ROW_PX).toBe(0);
        expect(event.count).toBe(1);
        expect(event.spacingTicks).toBe(0);
        expect(event.xStepBps).toBe(0);
        expect(CONTENT_REGISTRY.enemies[event.enemyId], event.enemyId).toBeDefined();
      }
      expect(events.find((e) => e.isMiniBoss === true)!.atScrollPx).toBe(BAND_HEAVY_ROW * CLASSIC_SCROLL_ROW_PX);
    });
  });

  it('scales enemy HP monotonically from 9_500 to 16_000 bps across the arc', () => {
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const scale = CLASSIC_HP_SCALE_BPS[stageIndex]!;
      for (const event of eventsOf(registry, sectorId)) {
        expect(event.hpScaleBps).toBe(event.isMiniBoss === true ? scale * 2 : scale);
      }
    });
  });

  it('maps ground units onto the roster by biome and scales groundXRaw 0..320 -> 250..9_750 bps (true tilemap span)', () => {
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const isWater = CLASSIC_STAGE_META[stageIndex]!.biomeId === WATER_BIOME;
      const ground = eventsOf(registry, sectorId).filter(
        (e) => e.path === 'scroll_ground' && e.linkedTurrets === undefined && e.enemyId !== 'enemy_bomb_depot',
      );
      expect(ground.map(rowOf)).toEqual(GROUND_CLASSES.map((_, i) => 40 + i * 20));
      expect(ground.map((e) => e.enemyId)).toEqual(isWater ? GROUND_EXPECTED_WATER : GROUND_EXPECTED_LAND);
      ground.forEach((event, i) => {
        expect(event.entryOffsetFx).toBe(0);
        expect(event.xFracBps).toBe(250 + Math.trunc((Math.min(i * 40, 320) * 9_500) / 320));
      });
      // Raw x 0 / 160 / 320 land on the left edge, the exact centre column and the right edge, so
      // tanks, turrets and hangars sit directly over their tilemap columns.
      expect(ground[0]!.xFracBps).toBe(250);
      expect(ground[4]!.xFracBps).toBe(5_000);
      expect(ground[9]!.xFracBps).toBe(9_750);
      expect(ground.every((e) => e.xFracBps >= 250 && e.xFracBps <= 9_750 && Number.isInteger(e.xFracBps))).toBe(true);
    });
  });

  it('maps air units onto the hp x speed ladder and flies authentic custom:N splines', () => {
    const paths = registry.classicSectors!.classic_s1.customFlightPaths!;
    CLASSIC_SECTOR_ORDER.forEach((sectorId) => {
      const events = eventsOf(registry, sectorId);
      for (const [enemyClass, enemyId] of AIR_LADDER) {
        const row = 340 + (enemyClass % 8);
        const event = events.find((e) => rowOf(e) === row && e.enemyId === enemyId);
        expect(event, enemyId).toBeDefined();
        expect(event!.path).toBe('spline');
        expect(event!.xFracBps).toBe(-1);
        expect(event!.splineId).toBe(`custom:${81 + (enemyClass % 3)}`);
        expect(event!.entryOffsetFx).toBe(0);
        expect(event!.hpScaleBps).toBe(CLASSIC_HP_SCALE_BPS[CLASSIC_SECTOR_ORDER.indexOf(sectorId)]);
      }
      // Empty spline slot -> straight entry from the hardware x (80 px -> 2_962 bps).
      const straight = events.filter((e) => e.path === 'straight');
      expect(straight).toHaveLength(1);
      expect(straight[0]!.enemyId).toBe('enemy_torpedo_bomber');
      expect(straight[0]!.splineId).toBeUndefined();
      expect(straight[0]!.xFracBps).toBe(2_962);
      expect(straight[0]!.entryOffsetFx).toBe(4_096);
      for (const event of events) {
        if (event.path !== 'spline') continue;
        expect(event.splineId).toMatch(CUSTOM_ID);
        const index = Number(CUSTOM_ID.exec(event.splineId!)![1]);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(SPLINE_COUNT);
        expect(paths[index]!.steps.length).toBeGreaterThan(0);
        expect(event.xFracBps).toBe(-1);
      }
      // The pathless air marker never becomes an enemy: the exact ROM event budget holds per stage.
      const romEvents = events.filter((e) => !ECONOMY_IDS.has(e.enemyId));
      expect(romEvents).toHaveLength(ROM_EVENTS_PER_STAGE);
    });
  });

  it('spawns peak heavies as socket-exact twin-turret vehicles (flying fortresses carry none) with one Mini-Boss per stage', () => {
    const paths = registry.classicSectors!.classic_s1.customFlightPaths!;
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const meta = CLASSIC_STAGE_META[stageIndex]!;
      const events = eventsOf(registry, sectorId);
      const heavies = events.filter((e) => HEAVY_HULL_IDS.has(e.enemyId));
      // Flying fortresses (200, 700), a ground class (480) and the in-band air records (500, 520, 540);
      // the same-row duplicate hull collapses.
      expect(heavies.map(rowOf)).toEqual([200, 480, 500, 520, 540, 700]);
      const expectedVehicle: EnemyId = meta.biomeId === WATER_BIOME ? 'enemy_heavy_cruiser' : 'enemy_heavy_landship';
      const expectedMounts = meta.biomeId === WATER_BIOME ? CRUISER_MOUNTS : LANDSHIP_MOUNTS;
      // In the sky citadel every air record flies; elsewhere only the records outside the peak band do.
      const flyingRows = meta.biomeId === SKY_BIOME ? [200, 500, 520, 540, 700] : FLYING_HEAVY_ROWS;
      const bombers = heavies.filter((e) => e.enemyId === 'enemy_super_bomber');
      expect(bombers.map(rowOf)).toEqual(flyingRows);
      for (const bomber of bombers) {
        // The flying fortress hull paints no ground turret sockets.
        expect(bomber.linkedTurrets).toBeUndefined();
        expect(bomber.path).toBe('spline');
        expect(bomber.xFracBps).toBe(-1);
        expect(paths[Number(CUSTOM_ID.exec(bomber.splineId!)![1])]!.steps.length).toBeGreaterThan(0);
      }
      const vehicles = heavies.filter((e) => e.linkedTurrets !== undefined);
      expect(vehicles.map(rowOf)).toEqual(meta.biomeId === SKY_BIOME ? [480] : [480, 500, 520, 540]);
      for (const vehicle of vehicles) {
        expect(vehicle.enemyId).toBe(expectedVehicle);
        expect(vehicle.linkedTurrets).toEqual(expectedMounts);
        expect(vehicle.path).toBe('scroll_ground');
        expect(vehicle.entryOffsetFx).toBe(0);
        expect(vehicle.splineId).toBeUndefined();
        expect(vehicle.xFracBps).toBeGreaterThanOrEqual(250);
        expect(vehicle.xFracBps).toBeLessThanOrEqual(9_750);
      }
      // The ground-layer class lands at its metatile x (160 -> 5_000 bps); air records use the path's hardware x.
      expect(vehicles[0]!.xFracBps).toBe(5_000);
      if (meta.biomeId !== SKY_BIOME) {
        expect(vehicles[1]!.xFracBps).toBe(7_481); // path 202 header x = 202 px (202 * 256 * 10_000 / 69_120)
      }
      // Exactly one Mini-Boss per stage: the latest in-band heavy, worth a medal cache and 2x stage HP.
      const miniBosses = events.filter((e) => e.isMiniBoss === true);
      expect(miniBosses).toHaveLength(1);
      expect(rowOf(miniBosses[0]!)).toBe(BAND_HEAVY_ROW);
      expect(miniBosses[0]!.guaranteedDrop).toBe('medal_cache');
      expect(miniBosses[0]!.hpScaleBps).toBe((CLASSIC_HP_SCALE_BPS[stageIndex]! * MINI_BOSS_HP_SCALE_BPS) / 10_000);
      expect(miniBosses[0]!.enemyId).toBe(meta.biomeId === SKY_BIOME ? 'enemy_super_bomber' : expectedVehicle);
      for (const other of heavies) {
        if (other === miniBosses[0]) continue;
        expect(other.isMiniBoss).toBeUndefined();
        expect(other.guaranteedDrop).toBeUndefined();
        expect(other.hpScaleBps).toBe(CLASSIC_HP_SCALE_BPS[stageIndex]);
      }
    });
  });

  it('groups consecutive identical (class, path) air spawns within 12 rows into squadrons', () => {
    CLASSIC_SECTOR_ORDER.forEach((sectorId) => {
      const events = eventsOf(registry, sectorId);
      const formed = events.filter((e) => e.formationId !== undefined);
      // Squadron A (5) + squadron B (2) + the tail pair of squadron C (2).
      expect(formed.map((e) => [e.formationId, rowOf(e)])).toEqual([
        [1, 100], [1, 104], [1, 108], [1, 112], [1, 116],
        [2, 500], [2, 506],
        [3, 640], [3, 644],
      ]);
      for (const event of formed) {
        expect(event.formationBonusDrop).toBe('medal_cache');
        expect(event.enemyId).toBe('enemy_torpedo_bomber');
      }
      // Lone spawns (row 300, the 40-row-gap leader at 600) and ground/heavy/economy events never group.
      expect(events.find((e) => rowOf(e) === 300)!.formationId).toBeUndefined();
      expect(events.find((e) => rowOf(e) === 600)!.formationId).toBeUndefined();
      for (const event of events) {
        if (event.path === 'scroll_ground' || HEAVY_HULL_IDS.has(event.enemyId) || ECONOMY_IDS.has(event.enemyId)) {
          expect(event.formationId).toBeUndefined();
          expect(event.formationBonusDrop).toBeUndefined();
        }
      }
      expect(new Set(formed.map((e) => e.formationId)).size).toBe(3);
    });
  });

  it('injects 16 P-icon blimps (Stages 1-8), 3 Zeppelins (2/5/8) and strictly 3 Bomb Depots (3/6/9)', () => {
    const blimpStages: number[] = [];
    const zeppelinStages: number[] = [];
    const depotStages: number[] = [];
    let blimps = 0;
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const events = eventsOf(registry, sectorId);
      const stageBlimps = events.filter((e) => e.enemyId === 'enemy_red_blimp');
      if (stageBlimps.length > 0) blimpStages.push(stageIndex + 1);
      blimps += stageBlimps.length;
      expect(stageBlimps.map((e) => e.atScrollPx)).toEqual(stageIndex < 8 ? [1_380, 2_880] : []);
      expect(stageBlimps.map((e) => e.xFracBps)).toEqual(stageIndex < 8 ? [3_500, 6_500] : []);
      for (const blimp of stageBlimps) {
        expect(blimp.guaranteedDrop).toBe('power');
        expect(blimp.path).toBe('hover_then_leave');
        expect(blimp.hpScaleBps).toBe(CLASSIC_HP_SCALE_BPS[stageIndex]);
      }
      const zeppelins = events.filter((e) => e.enemyId === 'enemy_retrofit_zeppelin');
      if (zeppelins.length > 0) zeppelinStages.push(stageIndex + 1);
      expect(zeppelins).toHaveLength(stageIndex === 1 || stageIndex === 4 || stageIndex === 7 ? 1 : 0);
      for (const zeppelin of zeppelins) {
        expect(zeppelin.guaranteedDrop).toBe('retrofit_crate');
        expect(zeppelin.path).toBe('hover_then_leave');
        expect(zeppelin.atScrollPx).toBe(2_304);
      }
      const depots = events.filter((e) => e.enemyId === 'enemy_bomb_depot');
      if (depots.length > 0) depotStages.push(stageIndex + 1);
      expect(depots).toHaveLength(stageIndex === 2 || stageIndex === 5 || stageIndex === 8 ? 1 : 0);
      for (const depot of depots) {
        expect(depot.guaranteedDrop).toBe('bomb');
        expect(depot.path).toBe('scroll_ground');
        expect(depot.atScrollPx).toBe(1_620);
      }
    });
    expect(blimps).toBe(16);
    expect(blimpStages).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(zeppelinStages).toEqual([2, 5, 8]);
    expect(depotStages).toEqual([3, 6, 9]);
  });

  it('derives a deterministic overlay hash from the core contentHash, the ROM fingerprint and the builder revision', () => {
    expect(registry.contentHash).toBe(computeClassicContentHash(CONTENT_HASH, 'deadbeef'));
    expect(registry.contentHash).toBe(buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY).contentHash);
    expect(registry.contentHash).toBe(buildClassicCampaignRegistry(syntheticParsedRom(), CONTENT_REGISTRY).contentHash);
    expect(registry.contentHash).not.toBe(CONTENT_HASH);
    expect(buildClassicCampaignRegistry(syntheticParsedRom('cafebabe'), CONTENT_REGISTRY).contentHash).not.toBe(registry.contentHash);
    expect(buildClassicCampaignRegistry(parsed, { ...CONTENT_REGISTRY, contentHash: CONTENT_HASH + 1 }).contentHash).not.toBe(registry.contentHash);
    // FNV-1a is byte-sensitive: a one-bit ROM fingerprint change reshuffles the whole hash.
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef')).not.toBe(computeClassicContentHash(CONTENT_HASH, 'deadbeee'));
    // The Classic builder revision is mixed in deterministically: the overlay hash always tracks
    // `CLASSIC_BUILDER_VERSION`, so a balance/layout bump retires replays and checkpoints of older builds.
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef')).toBe(
      computeClassicContentHash(CONTENT_HASH, 'deadbeef', CLASSIC_BUILDER_VERSION),
    );
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef', CLASSIC_BUILDER_VERSION)).not.toBe(
      computeClassicContentHash(CONTENT_HASH, 'deadbeef', CLASSIC_BUILDER_VERSION + 1),
    );
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef', CLASSIC_BUILDER_VERSION + 1)).toBe(
      computeClassicContentHash(CONTENT_HASH, 'deadbeef', CLASSIC_BUILDER_VERSION + 1),
    );
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef')).toBeGreaterThanOrEqual(0);
    expect(computeClassicContentHash(CONTENT_HASH, 'deadbeef')).toBeLessThanOrEqual(0xffff_ffff);
    expect(Number.isInteger(registry.contentHash)).toBe(true);
  });

  it('never mutates the base registry or the parsed ROM: core sectors, order and hash stay untouched', () => {
    expect(CONTENT_REGISTRY.classicSectors).toBeUndefined();
    expect(CONTENT_REGISTRY.classicSectorOrder).toBeUndefined();
    expect(CONTENT_REGISTRY.contentHash).toBe(CONTENT_HASH);
    expect(registry.sectors).toBe(CONTENT_REGISTRY.sectors);
    expect(registry.sectorOrder).toBe(CONTENT_REGISTRY.sectorOrder);
    expect(registry.sectorOrder).toHaveLength(6);
    expect(Object.keys(registry.sectors)).toEqual([
      'sec_1_emerald_foothills', 'sec_2_azure_armada', 'sec_3_foundry_rail',
      'sec_4_scorched_dune', 'sec_5_frostbound_perimeter', 'sec_6_sky_citadel',
    ]);
    expect(registry.enemies).toBe(CONTENT_REGISTRY.enemies);
    expect(registry.bosses).toBe(CONTENT_REGISTRY.bosses);
    expect(registry.airframes).toBe(CONTENT_REGISTRY.airframes);
    expect(registry.weapons).toBe(CONTENT_REGISTRY.weapons);
    for (const sector of Object.values(registry.sectors)) {
      expect(sector.segments.map((s) => s.kind)).not.toContain('scroll_map');
    }
    // `parsed` is deep-frozen: any write inside the builder would have thrown above.
    expect(Object.isFrozen(parsed.spawns)).toBe(true);
    expect(Object.isFrozen(parsed.splines[0])).toBe(true);
    expect(parsed.spawns).toHaveLength(SPAWNS_PER_STAGE * STAGE_COUNT);
  });
});

describe('classic campaign builder — live local Fire Shark (Europe) ROM', () => {
  it.skipIf(!hasLocalRom)('builds a 10-stage playable overlay from the player-supplied ROM', () => {
    const parsed = parseFireSharkRom(extractRomFromBytes(new Uint8Array(readFileSync(LOCAL_ROM))).bytes);
    const registry = buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY);
    expect(registry.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(registry.contentHash).toBe(buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY).contentHash);
    const paths = registry.classicSectors!.classic_s1.customFlightPaths!;
    expect(paths).toHaveLength(768);
    let totalFormations = 0;
    let totalHeavies = 0;
    CLASSIC_SECTOR_ORDER.forEach((sectorId, stageIndex) => {
      const sector = registry.classicSectors![sectorId];
      const events = scrollMapOf(sector).events;
      expect(events.length, sectorId).toBeGreaterThanOrEqual(200);
      expect(sector.tilemap!.cols).toBe(20);
      expect(sector.tilemap!.rows).toBe(parsed.stages[stageIndex]!.rowCount);
      expect(sector.tilemap!.tiles).toHaveLength(sector.tilemap!.rows * 20);
      // One metatile row = two ROM scroll rows; the parser's truncated final stage tail is at most one row short.
      expect(CLASSIC_TOTAL_SCROLL_PX - sector.tilemap!.rows * sector.tilemap!.rowHeightPx, sectorId).toBeLessThanOrEqual(TILEMAP_ROW_HEIGHT_PX);
      expect(sector.customFlightPaths).toHaveLength(768);
      // Linked twin-turret heavy vehicles in every stage but the all-flying sky citadel: each ground
      // vehicle mounts exactly its hull's socket pods, and every flying fortress mounts none.
      const heavies = events.filter((e) => HEAVY_HULL_IDS.has(e.enemyId));
      expect(heavies.length, sectorId).toBeGreaterThan(0);
      expect(events.filter((e) => e.isMiniBoss === true), sectorId).toHaveLength(1);
      for (const heavy of heavies) {
        if (heavy.enemyId === 'enemy_super_bomber') {
          expect(heavy.linkedTurrets, sectorId).toBeUndefined();
          continue;
        }
        expect(heavy.linkedTurrets, sectorId).toEqual(
          heavy.enemyId === 'enemy_heavy_cruiser' ? CRUISER_MOUNTS : LANDSHIP_MOUNTS,
        );
      }
      if (sectorId !== 'classic_s10') {
        expect(heavies.some((e) => e.linkedTurrets !== undefined), sectorId).toBe(true);
      }
      totalHeavies += heavies.length;
      // Grouped biplane squadrons share a formation id and award the Squadron Clear bonus.
      const formed = events.filter((e) => e.formationId !== undefined);
      expect(formed.length, sectorId).toBeGreaterThan(0);
      expect(formed.every((e) => e.formationId! > 0 && e.formationBonusDrop === 'medal_cache')).toBe(true);
      const ids = new Set(formed.map((e) => e.formationId));
      for (const id of ids) expect(formed.filter((e) => e.formationId === id).length, `${sectorId} formation ${id}`).toBeGreaterThanOrEqual(2);
      totalFormations += ids.size;
      // Every spline reference resolves to a non-empty custom:N path inside [0, 767].
      for (const event of events) {
        expect(CONTENT_REGISTRY.enemies[event.enemyId], event.enemyId).toBeDefined();
        expect(event.atScrollPx).toBeGreaterThanOrEqual(0);
        expect(event.atScrollPx).toBeLessThan(CLASSIC_TOTAL_SCROLL_PX);
        if (event.path !== 'spline') continue;
        expect(event.splineId).toMatch(CUSTOM_ID);
        const index = Number(CUSTOM_ID.exec(event.splineId!)![1]);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThanOrEqual(767);
        expect(paths[index]!.steps.length).toBeGreaterThan(0);
        expect(event.xFracBps).toBe(-1);
      }
      // Authentic ROM choreography dominates the sky: every stage flies well over a hundred spline flights.
      expect(events.filter((e) => e.path === 'spline').length, sectorId).toBeGreaterThanOrEqual(100);
    });
    expect(totalHeavies).toBeGreaterThanOrEqual(40);
    expect(totalFormations).toBeGreaterThanOrEqual(100);
    expect(parsed.spawns.length).toBeGreaterThanOrEqual(3_500);
  });
});
