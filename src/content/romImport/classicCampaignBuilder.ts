// Fire Sharker v0.6 — Clean-room Classic 10-Stage Campaign builder (Wave 2C).
//
// Converts a runtime-parsed `ParsedFireSharkRom` (the player's own local *Fire Shark* / *Same! Same! Same!*
// image; zero ROM bytes live in git) into a derived `ContentRegistry` overlay: ten `scroll_map` + `boss`
// classic sectors, all 768 hardware-decoded flight splines, and a balanced Fire Sharker economy
// (16 P-icons, 3 Retrofit Zeppelins, strictly 3 Bomb Depots). Pure authored code: zero DOM, zero PixiJS,
// zero Node `fs`, zero `Math.*`. The base registry's `sectors` / `sectorOrder` are never touched.
//
// ROM spawn records are mapped by decoded *properties* (enemy-class `hpWord` / `speedWord`, ground flag,
// spline reference, sub-type) — never by copied tables. The ROM carries no Fire Sharker semantics, so every
// threshold below is an explicit, documented design guess tuned for brisk arcade pacing.
import { PLAYFIELD_W_FX, SCROLL_BASE_FX } from '../../sim/constants';
import { clampInt, divTrunc } from '../../sim/math/fixed';
import { STAGE_SCROLL_ROWS, type ParsedFireSharkRom, type ParsedRomEnemyClass, type ParsedRomSpawn, type ParsedRomStage } from './fireSharkRomParser';
import {
  BGM_BOSS_SECTOR,
  type BossId,
  type BossSegmentDef,
  type ClassicSectorId,
  type ContentRegistry,
  type EnemyId,
  type EnemyPathKind,
  type GuaranteedDropKind,
  type LinkedTurretMountDef,
  type ScrollMapSegmentDef,
  type ScrollSpawnEventDef,
  type SectorDef,
  type SectorId,
  type SectorTilemapDef,
  type SplinePathDef,
  type SplineStepDef,
  type TrackId,
} from '../types';

/* ------------------------------------------------------------------ */
/* Stage identity                                                      */
/* ------------------------------------------------------------------ */

export const CLASSIC_SECTOR_ORDER: readonly ClassicSectorId[] = [
  'classic_s1',
  'classic_s2',
  'classic_s3',
  'classic_s4',
  'classic_s5',
  'classic_s6',
  'classic_s7',
  'classic_s8',
  'classic_s9',
  'classic_s10',
] as const;

export interface ClassicStageMeta {
  readonly sectorId: ClassicSectorId;
  /** HUD / banner stage name. */
  readonly displayName: string;
  /** Core biome palette + terrain renderer used to paint the ROM tilemap. */
  readonly biomeId: SectorId;
  readonly trackId: TrackId;
  /** Escalated rematch arc: 6 iconic bosses across 10 stages, Otakebi closes the run. */
  readonly bossId: BossId;
}

export const CLASSIC_STAGE_META: readonly ClassicStageMeta[] = [
  { sectorId: 'classic_s1', displayName: 'COASTAL AIRFIELD', biomeId: 'sec_1_emerald_foothills', trackId: 'bgm_sector1', bossId: 'boss_s1_colossus' },
  { sectorId: 'classic_s2', displayName: 'SCORCHED CANYON', biomeId: 'sec_4_scorched_dune', trackId: 'bgm_sector4', bossId: 'boss_s2_dreadnought' },
  { sectorId: 'classic_s3', displayName: 'AZURE ARMADA', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s3_rail_fortress' },
  { sectorId: 'classic_s4', displayName: 'ARMORED HIGHWAY', biomeId: 'sec_3_foundry_rail', trackId: 'bgm_sector3', bossId: 'boss_s4_twin_leviathan' },
  { sectorId: 'classic_s5', displayName: 'JUNGLE RIVERFRONT', biomeId: 'sec_1_emerald_foothills', trackId: 'bgm_sector1', bossId: 'boss_s2_dreadnought' },
  { sectorId: 'classic_s6', displayName: 'IRON HARBOR', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s3_rail_fortress' },
  { sectorId: 'classic_s7', displayName: 'FROZEN AIRBASE', biomeId: 'sec_5_frostbound_perimeter', trackId: 'bgm_sector5', bossId: 'boss_s5_cryo_carrier' },
  { sectorId: 'classic_s8', displayName: 'FOUNDRY CITADEL', biomeId: 'sec_3_foundry_rail', trackId: 'bgm_sector3', bossId: 'boss_s4_twin_leviathan' },
  { sectorId: 'classic_s9', displayName: 'DREADNOUGHT FLEET', biomeId: 'sec_2_azure_armada', trackId: 'bgm_sector2', bossId: 'boss_s5_cryo_carrier' },
  { sectorId: 'classic_s10', displayName: 'SKY FORTRESS', biomeId: 'sec_6_sky_citadel', trackId: 'bgm_sector6', bossId: 'boss_s6_otakebi' },
] as const;

const WATER_BIOME_ID: SectorId = 'sec_2_azure_armada';
const SKY_BIOME_ID: SectorId = 'sec_6_sky_citadel';

/* ------------------------------------------------------------------ */
/* Pacing & economy                                                    */
/* ------------------------------------------------------------------ */

/** Logical px per ROM scroll row: 768 rows x 6 px = 4_608 px per stage. */
export const CLASSIC_SCROLL_ROW_PX = 6;
export const CLASSIC_TOTAL_SCROLL_PX: number = STAGE_SCROLL_ROWS * CLASSIC_SCROLL_ROW_PX;
/** 1 px/tick (60 px/s): ~76 s per stage, a 10-stage run lands around 12-15 minutes. */
export const CLASSIC_SCROLL_SPEED_FX = SCROLL_BASE_FX;
/** Boss approach time after the scroll map completes. */
export const CLASSIC_BOSS_ENTRY_TICKS = 120;
/**
 * Metatile row height consumed by the 2D landmark terrain renderer: one metatile row spans exactly
 * two ROM scroll rows, so 384 rows x 12 px = 4_608 px and landmarks scroll 1:1 with their spawns.
 */
export const TILEMAP_ROW_HEIGHT_PX = 2 * CLASSIC_SCROLL_ROW_PX;
const TILEMAP_COLS = 20;

/**
 * Classic builder revision, mixed into the overlay hash. Bump it whenever builder output changes in a
 * way old replays / checkpoints cannot resume against, so incompatible saves are retired cleanly.
 */
export const CLASSIC_BUILDER_VERSION = 2;

/** Monotonic HP scale: 9_500 (Stage 1) -> 16_000 (Stage 10). */
export const CLASSIC_HP_SCALE_BPS: readonly number[] = [
  9_500, 10_250, 11_000, 11_750, 12_500, 13_250, 14_000, 14_750, 15_500, 16_000,
];
/** Peak set-piece multiplier on top of the stage scale (core Elite Mini-Bosses run 2.5x-4.5x). */
const MINI_BOSS_HP_SCALE_BPS = 20_000;

/** Stages 1-8 carry the Power curve; Stages 9-10 are the Lv 6 MAX victory lap. */
const P_ICON_STAGE_COUNT = 8;
/** Scroll rows of the two Red Blimps inside a stage (30% / 62% of the map). */
const RED_BLIMP_ROWS: readonly number[] = [230, 480];
const RED_BLIMP_X_FRAC_BPS: readonly number[] = [3_500, 6_500];
/** Retrofit Zeppelins (mid-stage) on Stages 2, 5, 8. */
const ZEPPELIN_STAGE_INDEXES: readonly number[] = [1, 4, 7];
const ZEPPELIN_ROW = 384;
const ZEPPELIN_X_FRAC_BPS = 5_000;
/** Tight bomb economy: exactly 3 Bomb Depots across the whole 10-stage arc (Stages 3, 6, 9). */
const BOMB_DEPOT_STAGE_INDEXES: readonly number[] = [2, 5, 8];
const BOMB_DEPOT_ROW = 270;
const BOMB_DEPOT_X_FRAC_BPS = 5_000;
/** Air units enter 16 px above the top edge so they fly onto the playfield. */
const AIR_ENTRY_OFFSET_FX = 4_096;

/* ------------------------------------------------------------------ */
/* ROM property -> Fire Sharker mapping thresholds                    */
/* ------------------------------------------------------------------ */

/** Enemy-class indices >= 0x40 are the ROM's set-piece / marker classes. */
const HEAVY_CLASS_MIN = 0x40;
/** Enemy-table HP words >= 0x10 sit far above the 0..4 hit ladder of regular units. */
const HEAVY_HP_WORD_MIN = 0x10;
/** "Mid-stage" band (scroll rows) in which the peak heavy encounter becomes the stage Mini-Boss. */
const PEAK_ROW_MIN = 480;
const PEAK_ROW_MAX = 640;
/** Consecutive identical (class, spline) air spawns within this many rows form one squadron. */
const FORMATION_ROW_GAP = 12;
const FORMATION_MIN_MEMBERS = 2;
/** Speed words >= 0x4000 are the ROM's fast flyers; anything slower flies the bomber/gunship variant. */
const FAST_SPEED_WORD_MIN = 16_384;
/** Sub-types >= 0xC0 mark destructible landmark records (hangars, bridge decks). */
const STRUCTURE_SUB_TYPE_MIN = 0xc0;
/** Raw ground x runs 0..320 metatile units (20 columns x 16 tiles) across the full playfield width,
 *  gently clamped to 250..9_750 bps so tanks, turrets and hangars sit over their tilemap columns. */
const GROUND_X_RAW_MAX = 320;
const GROUND_X_FRAC_MIN_BPS = 250;
const GROUND_X_FRAC_MAX_BPS = 9_750;
const SPAWN_X_FRAC_MIN_BPS = 500;
const SPAWN_X_FRAC_MAX_BPS = 9_500;
/** `xFracBps: -1` tells the spline runner to use the path's own hardware-decoded start position. */
const SPLINE_X_FRAC_BPS = -1;
const FX_PER_PX = 256;
const BPS_ONE = 10_000;

type HeavyVehicleEnemyId = 'enemy_heavy_landship' | 'enemy_heavy_cruiser';

/**
 * Socket-exact turret pods (logical px x 256, hull-centre origin) matching the painted barbette centres
 * of `render/sprites/bakery/enemiesHeavy.ts`. `enemy_super_bomber` paints no ground turret sockets, so
 * flying fortresses carry none.
 */
const HEAVY_VEHICLE_TURRET_MOUNTS: Readonly<Record<HeavyVehicleEnemyId, readonly LinkedTurretMountDef[]>> = {
  enemy_heavy_landship: [
    { offsetXFx: 0, offsetYFx: -1_536 }, // (0, -6) rear barbette
    { offsetXFx: 0, offsetYFx: 1_280 }, // (0, +5) front barbette
  ],
  enemy_heavy_cruiser: [
    { offsetXFx: 0, offsetYFx: -3_712 }, // (0, -14.5) stern barbette ring
    { offsetXFx: 0, offsetYFx: 2_816 }, // (0, +11) bow barbette ring
  ],
};

/* ------------------------------------------------------------------ */
/* Flight splines                                                      */
/* ------------------------------------------------------------------ */

/** All 768 ROM paths as `'custom:N'` spline defs; leg speeds default to each host's base speed. */
function buildCustomFlightPaths(parsed: ParsedFireSharkRom): SplinePathDef[] {
  const paths: SplinePathDef[] = [];
  for (let index = 0; index < parsed.splines.length; index++) {
    const spline = parsed.splines[index]!;
    const steps: SplineStepDef[] = [];
    for (const step of spline.steps) {
      steps.push({
        angle1024: step.angle1024,
        durationTicks: step.durationTicks >= 1 ? step.durationTicks : 1,
        fireActive: step.fireActive,
        pause: step.pause,
      });
    }
    paths.push({
      id: `custom:${index}`,
      startXFx: spline.x0Px * FX_PER_PX,
      startYFx: spline.y0Px * FX_PER_PX,
      steps,
    });
  }
  return paths;
}

/** Authentic spline flight when the referenced path has legs; otherwise a straight entry from its hardware x. */
interface SplineFlight {
  readonly path: EnemyPathKind;
  readonly splineId?: string;
  readonly xFracBps: number;
  readonly entryOffsetFx: number;
}

function splineFlight(spline: SplinePathDef | undefined): SplineFlight {
  if (spline !== undefined && spline.steps.length > 0) {
    return { path: 'spline', splineId: spline.id, xFracBps: SPLINE_X_FRAC_BPS, entryOffsetFx: 0 };
  }
  return {
    path: 'straight',
    xFracBps: clampInt(divTrunc((spline?.startXFx ?? 0) * BPS_ONE, PLAYFIELD_W_FX), SPAWN_X_FRAC_MIN_BPS, SPAWN_X_FRAC_MAX_BPS),
    entryOffsetFx: AIR_ENTRY_OFFSET_FX,
  };
}

/* ------------------------------------------------------------------ */
/* Enemy mapping                                                       */
/* ------------------------------------------------------------------ */

function enemyClassOf(enemyClasses: readonly ParsedRomEnemyClass[], spawn: ParsedRomSpawn): ParsedRomEnemyClass | undefined {
  return spawn.enemyClass < enemyClasses.length ? enemyClasses[spawn.enemyClass] : undefined;
}

/** Set-piece classes (>= 0x40) or far-above-ladder HP words become heavy multi-turret vehicles. */
function isHeavySpawn(enemyClasses: readonly ParsedRomEnemyClass[], spawn: ParsedRomSpawn): boolean {
  if (spawn.enemyClass >= HEAVY_CLASS_MIN) return true;
  const enemyClass = enemyClassOf(enemyClasses, spawn);
  return enemyClass !== undefined && enemyClass.hpWord >= HEAVY_HP_WORD_MIN;
}

/** Durability ladder x agility ladder, mapped onto the aerial roster. */
function airEnemyIdFor(enemyClass: ParsedRomEnemyClass | undefined): EnemyId {
  const hp = enemyClass?.hpWord ?? 0;
  const fast = (enemyClass?.speedWord ?? 0) >= FAST_SPEED_WORD_MIN;
  if (hp <= 0) return fast ? 'enemy_scout_fighter' : 'enemy_slag_minelayer';
  if (hp <= 2) return fast ? 'enemy_flank_interceptor' : 'enemy_torpedo_bomber';
  if (hp <= 3) return fast ? 'enemy_carrier_ace' : 'enemy_missile_corvette';
  return fast ? 'enemy_mirage_ace' : 'enemy_heavy_gunship';
}

/**
 * Scrolling-layer units: destructible landmarks (sub-type >= 0xC0), then the naval roster on water
 * biomes, and on land static emplacements (speed 0) versus the mobile vehicle HP ladder.
 */
function groundEnemyIdFor(isWater: boolean, spawn: ParsedRomSpawn, enemyClass: ParsedRomEnemyClass | undefined): EnemyId {
  const hp = enemyClass?.hpWord ?? 0;
  if (spawn.subType >= STRUCTURE_SUB_TYPE_MIN) return hp <= 0 ? 'enemy_destructible_bridge' : 'enemy_destructible_hangar';
  if (isWater) return hp >= 3 ? 'enemy_destroyer' : 'enemy_gunboat';
  if ((enemyClass?.speedWord ?? 0) === 0) return hp <= 0 ? 'enemy_aa_turret' : 'enemy_shutter_bunker';
  if (hp <= 2) return 'enemy_light_tank';
  if (hp <= 3) return 'enemy_heavy_tank';
  return 'enemy_shutter_bunker';
}

/** Peak mid-stage heavies roll in as armored ground vehicles; naval biomes field cruisers. */
function heavyVehicleEnemyIdFor(biomeId: SectorId): HeavyVehicleEnemyId {
  return biomeId === WATER_BIOME_ID ? 'enemy_heavy_cruiser' : 'enemy_heavy_landship';
}

/** `groundXRaw` 0..320 -> 250..9_750 bps (clamped, integer-exact). */
function groundXFractBps(groundXRaw: number): number {
  const clamped = clampInt(groundXRaw, 0, GROUND_X_RAW_MAX);
  return clampInt(
    GROUND_X_FRAC_MIN_BPS + divTrunc(clamped * (GROUND_X_FRAC_MAX_BPS - GROUND_X_FRAC_MIN_BPS), GROUND_X_RAW_MAX),
    GROUND_X_FRAC_MIN_BPS,
    GROUND_X_FRAC_MAX_BPS,
  );
}

/* ------------------------------------------------------------------ */
/* Scroll events                                                       */
/* ------------------------------------------------------------------ */

interface ScrollEventDraft {
  readonly atScrollPx: number;
  readonly enemyId: EnemyId;
  readonly xFracBps: number;
  readonly entryOffsetFx: number;
  readonly hpScaleBps: number;
  readonly path: EnemyPathKind;
  readonly splineId?: string;
  readonly linkedTurrets?: readonly LinkedTurretMountDef[];
  readonly guaranteedDrop?: GuaranteedDropKind;
  readonly isMiniBoss?: boolean;
}

/** One record = one spawn; optional fields are omitted rather than set to `undefined`. */
function makeScrollEvent(draft: ScrollEventDraft): ScrollSpawnEventDef {
  return {
    atScrollPx: draft.atScrollPx,
    enemyId: draft.enemyId,
    count: 1,
    spacingTicks: 0,
    xFracBps: draft.xFracBps,
    xStepBps: 0,
    entryOffsetFx: draft.entryOffsetFx,
    hpScaleBps: draft.hpScaleBps,
    path: draft.path,
    ...(draft.splineId === undefined ? {} : { splineId: draft.splineId }),
    ...(draft.linkedTurrets === undefined ? {} : { linkedTurrets: draft.linkedTurrets }),
    ...(draft.guaranteedDrop === undefined ? {} : { guaranteedDrop: draft.guaranteedDrop }),
    ...(draft.isMiniBoss === undefined ? {} : { isMiniBoss: draft.isMiniBoss }),
  };
}

interface PlannedSpawn {
  readonly event: ScrollSpawnEventDef;
  readonly scrollRow: number;
  /** `(class, spline)` key for groupable air squadrons; `null` for everything else. */
  readonly formationKey: string | null;
}

interface StagePlanContext {
  readonly enemyClasses: readonly ParsedRomEnemyClass[];
  readonly flightPaths: readonly SplinePathDef[];
  readonly biomeId: SectorId;
  readonly isWater: boolean;
  readonly hpScaleBps: number;
  /** Absolute scroll row of the stage's peak heavy encounter; -1 when the stage has none. */
  readonly peakRow: number;
  /** `scrollRow:path` (or `scrollRow:groundX`) keys already realized as a heavy hull; multi-section records collapse into one. */
  readonly heavyHulls: Set<string>;
}

function splineAt(ctx: StagePlanContext, spawn: ParsedRomSpawn): SplinePathDef | undefined {
  return spawn.pathIndex >= 0 && spawn.pathIndex < ctx.flightPaths.length ? ctx.flightPaths[spawn.pathIndex] : undefined;
}

function planHeavySpawn(ctx: StagePlanContext, spawn: ParsedRomSpawn, atScrollPx: number, relativeRow: number): PlannedSpawn | null {
  const isPeak = relativeRow >= PEAK_ROW_MIN && relativeRow < PEAK_ROW_MAX;
  const isMiniBoss = spawn.scrollRow === ctx.peakRow;
  const hpScaleBps = isMiniBoss ? divTrunc(ctx.hpScaleBps * MINI_BOSS_HP_SCALE_BPS, BPS_ONE) : ctx.hpScaleBps;
  const peakMarks = isMiniBoss ? { guaranteedDrop: 'medal_cache' as const, isMiniBoss: true } : {};
  // Multi-section hulls (several records on one row sharing one path) collapse into a single vehicle.
  const vehicleKey = spawn.isGround ? `${spawn.scrollRow}:g${spawn.groundXRaw}` : `${spawn.scrollRow}:${spawn.pathIndex}`;
  if (ctx.heavyHulls.has(vehicleKey)) return null;
  ctx.heavyHulls.add(vehicleKey);
  const spline = splineAt(ctx, spawn);
  // Air records fly: sky-citadel fortresses always, and any spline record outside the peak band.
  const flies = !spawn.isGround && (ctx.biomeId === SKY_BIOME_ID || (spawn.pathIndex >= 0 && !isPeak));
  if (flies) {
    // Flying fortress on its authentic ROM path (straight entry when the path is empty); no ground turrets.
    return {
      event: makeScrollEvent({
        atScrollPx,
        enemyId: 'enemy_super_bomber',
        hpScaleBps,
        ...splineFlight(spline),
        ...peakMarks,
      }),
      scrollRow: spawn.scrollRow,
      formationKey: null,
    };
  }
  // Peak encounters roll onto the map as armored ground vehicles at their hardware x.
  const xFracBps = spawn.isGround
    ? groundXFractBps(spawn.groundXRaw)
    : clampInt(divTrunc((spline?.startXFx ?? 0) * BPS_ONE, PLAYFIELD_W_FX), GROUND_X_FRAC_MIN_BPS, GROUND_X_FRAC_MAX_BPS);
  const vehicleId = heavyVehicleEnemyIdFor(ctx.biomeId);
  return {
    event: makeScrollEvent({
      atScrollPx,
      enemyId: vehicleId,
      xFracBps,
      entryOffsetFx: 0,
      hpScaleBps,
      path: 'scroll_ground',
      linkedTurrets: HEAVY_VEHICLE_TURRET_MOUNTS[vehicleId],
      ...peakMarks,
    }),
    scrollRow: spawn.scrollRow,
    formationKey: null,
  };
}

function planRomSpawn(ctx: StagePlanContext, spawn: ParsedRomSpawn, stage: ParsedRomStage): PlannedSpawn | null {
  const relativeRow = spawn.scrollRow - stage.scrollRowStart;
  if (relativeRow < 0 || relativeRow >= STAGE_SCROLL_ROWS) return null;
  const atScrollPx = relativeRow * CLASSIC_SCROLL_ROW_PX;
  const enemyClass = enemyClassOf(ctx.enemyClasses, spawn);
  if (isHeavySpawn(ctx.enemyClasses, spawn)) return planHeavySpawn(ctx, spawn, atScrollPx, relativeRow);
  if (spawn.isGround) {
    return {
      event: makeScrollEvent({
        atScrollPx,
        enemyId: groundEnemyIdFor(ctx.isWater, spawn, enemyClass),
        xFracBps: groundXFractBps(spawn.groundXRaw),
        entryOffsetFx: 0,
        hpScaleBps: ctx.hpScaleBps,
        path: 'scroll_ground',
      }),
      scrollRow: spawn.scrollRow,
      formationKey: null,
    };
  }
  if (spawn.pathIndex < 0) return null; // Pathless air records are ROM stage markers, never enemies.
  return {
    event: makeScrollEvent({
      atScrollPx,
      enemyId: airEnemyIdFor(enemyClass),
      hpScaleBps: ctx.hpScaleBps,
      ...splineFlight(splineAt(ctx, spawn)),
    }),
    scrollRow: spawn.scrollRow,
    formationKey: `${spawn.enemyClass}:${spawn.pathIndex}`,
  };
}

/** Absolute scroll row of the peak (latest mid-band) heavy; falls back to the latest heavy overall. */
function peakHeavyRow(parsed: ParsedFireSharkRom, stage: ParsedRomStage): number {
  let bandPeak = -1;
  let anyPeak = -1;
  for (const spawn of parsed.spawns) {
    if (spawn.stageIndex !== stage.stageIndex || !isHeavySpawn(parsed.enemyClasses, spawn)) continue;
    if (spawn.scrollRow > anyPeak) anyPeak = spawn.scrollRow;
    const relativeRow = spawn.scrollRow - stage.scrollRowStart;
    if (relativeRow >= PEAK_ROW_MIN && relativeRow < PEAK_ROW_MAX && spawn.scrollRow > bandPeak) bandPeak = spawn.scrollRow;
  }
  return bandPeak >= 0 ? bandPeak : anyPeak;
}

/**
 * Shares one `formationId` (+ Squadron Clear medal cache) across each squadron run: successive spawns of
 * the same `(class, spline)` key no more than `FORMATION_ROW_GAP` rows apart. Other records interleaved by
 * the ROM table never break a stream, so authentic Toaplan flock choreography stays grouped.
 */
function withFormations(plans: readonly PlannedSpawn[]): ScrollSpawnEventDef[] {
  const formationIds: number[] = new Array<number>(plans.length).fill(0);
  const openRuns = new Map<string, number[]>();
  const closedRuns: number[][] = [];
  for (let i = 0; i < plans.length; i++) {
    const plan = plans[i]!;
    const key = plan.formationKey;
    if (key === null) continue;
    const run = openRuns.get(key);
    if (run === undefined || plan.scrollRow - plans[run[run.length - 1]!]!.scrollRow > FORMATION_ROW_GAP) {
      if (run !== undefined) closedRuns.push(run);
      openRuns.set(key, [i]);
      continue;
    }
    run.push(i);
  }
  // Runs are created in table order, so ids follow each squadron's first spawn.
  const orderedRuns = [...openRuns.values(), ...closedRuns].sort((a, b) => a[0]! - b[0]!);
  let nextFormationId = 1;
  for (const run of orderedRuns) {
    if (run.length < FORMATION_MIN_MEMBERS) continue;
    for (const index of run) formationIds[index] = nextFormationId;
    nextFormationId += 1;
  }
  const events: ScrollSpawnEventDef[] = [];
  for (let i = 0; i < plans.length; i++) {
    const formationId = formationIds[i]!;
    const plan = plans[i]!;
    events.push(formationId === 0 ? plan.event : { ...plan.event, formationId, formationBonusDrop: 'medal_cache' });
  }
  return events;
}

/** Balanced Fire Sharker economy layered onto the authentic ROM wave table. */
function economyEvents(stageIndex: number, hpScaleBps: number): ScrollSpawnEventDef[] {
  const events: ScrollSpawnEventDef[] = [];
  if (stageIndex < P_ICON_STAGE_COUNT) {
    for (let i = 0; i < RED_BLIMP_ROWS.length; i++) {
      events.push(
        makeScrollEvent({
          atScrollPx: RED_BLIMP_ROWS[i]! * CLASSIC_SCROLL_ROW_PX,
          enemyId: 'enemy_red_blimp',
          xFracBps: RED_BLIMP_X_FRAC_BPS[i]!,
          entryOffsetFx: AIR_ENTRY_OFFSET_FX,
          hpScaleBps,
          path: 'hover_then_leave',
          guaranteedDrop: 'power',
        }),
      );
    }
  }
  if (ZEPPELIN_STAGE_INDEXES.includes(stageIndex)) {
    events.push(
      makeScrollEvent({
        atScrollPx: ZEPPELIN_ROW * CLASSIC_SCROLL_ROW_PX,
        enemyId: 'enemy_retrofit_zeppelin',
        xFracBps: ZEPPELIN_X_FRAC_BPS,
        entryOffsetFx: AIR_ENTRY_OFFSET_FX,
        hpScaleBps,
        path: 'hover_then_leave',
        guaranteedDrop: 'retrofit_crate',
      }),
    );
  }
  if (BOMB_DEPOT_STAGE_INDEXES.includes(stageIndex)) {
    events.push(
      makeScrollEvent({
        atScrollPx: BOMB_DEPOT_ROW * CLASSIC_SCROLL_ROW_PX,
        enemyId: 'enemy_bomb_depot',
        xFracBps: BOMB_DEPOT_X_FRAC_BPS,
        entryOffsetFx: 0,
        hpScaleBps,
        path: 'scroll_ground',
        guaranteedDrop: 'bomb',
      }),
    );
  }
  return events;
}

function buildStageScrollEvents(
  parsed: ParsedFireSharkRom,
  stage: ParsedRomStage,
  meta: ClassicStageMeta,
  flightPaths: readonly SplinePathDef[],
): ScrollSpawnEventDef[] {
  const hpScaleBps = CLASSIC_HP_SCALE_BPS[stage.stageIndex] ?? CLASSIC_HP_SCALE_BPS[0]!;
  const ctx: StagePlanContext = {
    enemyClasses: parsed.enemyClasses,
    flightPaths,
    biomeId: meta.biomeId,
    isWater: meta.biomeId === WATER_BIOME_ID,
    hpScaleBps,
    peakRow: peakHeavyRow(parsed, stage),
    heavyHulls: new Set<string>(),
  };
  const plans: PlannedSpawn[] = [];
  for (const spawn of parsed.spawns) {
    if (spawn.stageIndex !== stage.stageIndex) continue;
    const plan = planRomSpawn(ctx, spawn, stage);
    if (plan !== null) plans.push(plan);
  }
  // Stable sort keeps same-row ROM order intact; injected drops slot in by scroll distance.
  const events = withFormations(plans).concat(economyEvents(stage.stageIndex, hpScaleBps));
  events.sort((a, b) => a.atScrollPx - b.atScrollPx);
  return events;
}

/* ------------------------------------------------------------------ */
/* Sectors & registry overlay                                          */
/* ------------------------------------------------------------------ */

function bossTrackFor(bossId: BossId): TrackId {
  if (bossId === 'boss_s6_otakebi') return 'bgm_boss_otakebi';
  if (bossId === 'boss_s2_dreadnought' || bossId === 'boss_s4_twin_leviathan') return 'bgm_boss_act';
  return BGM_BOSS_SECTOR;
}

/** Act I: the four flagship debuts (Stages 1-4); Act II: dreadnought / fortress rematches (5-7); Act III: finale (8-10). */
function actIndexFor(stageIndex: number): 1 | 2 | 3 {
  if (stageIndex < 4) return 1;
  if (stageIndex < 7) return 2;
  return 3;
}

const ACT_SALVAGE_BPS: readonly number[] = [10_000, 13_000, 16_000];
const CLEAR_NO_HIT_BONUS_SALVAGE = 10;
const CLEAR_XP_REWARD_BASE = 120;
const CLEAR_XP_REWARD_STEP = 20;
const EMPTY_TILES: Uint8Array = new Uint8Array(0);

function buildClassicSector(
  parsed: ParsedFireSharkRom,
  stageIndex: number,
  flightPaths: readonly SplinePathDef[],
): SectorDef<ClassicSectorId> {
  const meta = CLASSIC_STAGE_META[stageIndex]!;
  const stage = parsed.stages[stageIndex];
  const actIndex = actIndexFor(stageIndex);
  const stageNumber = stageIndex + 1;
  const tilemap: SectorTilemapDef = {
    cols: TILEMAP_COLS,
    rows: stage?.rowCount ?? 0,
    tiles: stage?.tiles ?? EMPTY_TILES,
    rowHeightPx: TILEMAP_ROW_HEIGHT_PX,
    biomeId: meta.biomeId,
  };
  const scrollMap: ScrollMapSegmentDef = {
    kind: 'scroll_map',
    index: 0,
    totalScrollPx: CLASSIC_TOTAL_SCROLL_PX,
    scrollSpeedFx: CLASSIC_SCROLL_SPEED_FX,
    events: stage === undefined ? [] : buildStageScrollEvents(parsed, stage, meta, flightPaths),
  };
  const boss: BossSegmentDef = {
    kind: 'boss',
    index: 1,
    bossId: meta.bossId,
    entryTicks: CLASSIC_BOSS_ENTRY_TICKS,
  };
  return {
    id: meta.sectorId,
    index: stageIndex,
    actIndex,
    actSalvageBps: ACT_SALVAGE_BPS[actIndex - 1]!,
    trackId: meta.trackId,
    bossTrackId: bossTrackFor(meta.bossId),
    techTier: actIndex,
    bossId: meta.bossId,
    clearNoHitBonusSalvage: CLEAR_NO_HIT_BONUS_SALVAGE,
    clearXpReward: CLEAR_XP_REWARD_BASE + stageIndex * CLEAR_XP_REWARD_STEP,
    segments: [scrollMap, boss],
    tilemap,
    customFlightPaths: flightPaths,
    displayName: meta.displayName,
    actLabel: `CLASSIC // STAGE ${stageNumber < 10 ? '0' : ''}${stageNumber}`,
  };
}

/** Exact 32-bit FNV-1a byte mix (prime 0x01000193 via shifts/adds, no `Math.imul`). */
function fnvMixByte(h: number, byte: number): number {
  const x = (h ^ (byte & 0xff)) >>> 0;
  return (x + ((x << 1) >>> 0) + ((x << 4) >>> 0) + ((x << 7) >>> 0) + ((x << 8) >>> 0) + ((x << 24) >>> 0)) >>> 0;
}

function fnvMixUint32(h: number, value: number): number {
  let next = fnvMixByte(h, value >>> 24);
  next = fnvMixByte(next, value >>> 16);
  next = fnvMixByte(next, value >>> 8);
  return fnvMixByte(next, value);
}

/**
 * Deterministic overlay hash: FNV-1a over the ROM fingerprint seeded by the core `contentHash`, then
 * the builder revision, the scroll/tilemap pacing and the HP ladder so any Classic builder balance or
 * layout change retires incompatible old replays and checkpoints.
 */
export function computeClassicContentHash(
  baseContentHash: number,
  romHash: string,
  builderVersion: number = CLASSIC_BUILDER_VERSION,
): number {
  let h = fnvMixByte(baseContentHash >>> 0, 0x43); // 'C' tag
  for (let i = 0; i < romHash.length; i++) h = fnvMixByte(h, romHash.charCodeAt(i));
  h = fnvMixUint32(h, builderVersion);
  h = fnvMixUint32(h, CLASSIC_SCROLL_ROW_PX);
  h = fnvMixUint32(h, TILEMAP_ROW_HEIGHT_PX);
  for (const scale of CLASSIC_HP_SCALE_BPS) h = fnvMixUint32(h, scale);
  return h >>> 0;
}

/**
 * Builds the Classic 10-Stage Campaign overlay. `baseRegistry.sectors` / `sectorOrder` (and every other
 * core table) are shared by reference, so the core `CONTENT_REGISTRY` is never mutated.
 */
export function buildClassicCampaignRegistry(parsed: ParsedFireSharkRom, baseRegistry: ContentRegistry): ContentRegistry {
  const flightPaths = buildCustomFlightPaths(parsed);
  const classicSectors: Readonly<Record<ClassicSectorId, SectorDef<ClassicSectorId>>> = {
    classic_s1: buildClassicSector(parsed, 0, flightPaths),
    classic_s2: buildClassicSector(parsed, 1, flightPaths),
    classic_s3: buildClassicSector(parsed, 2, flightPaths),
    classic_s4: buildClassicSector(parsed, 3, flightPaths),
    classic_s5: buildClassicSector(parsed, 4, flightPaths),
    classic_s6: buildClassicSector(parsed, 5, flightPaths),
    classic_s7: buildClassicSector(parsed, 6, flightPaths),
    classic_s8: buildClassicSector(parsed, 7, flightPaths),
    classic_s9: buildClassicSector(parsed, 8, flightPaths),
    classic_s10: buildClassicSector(parsed, 9, flightPaths),
  };
  return {
    ...baseRegistry,
    contentHash: computeClassicContentHash(baseRegistry.contentHash, parsed.romHash),
    classicSectors,
    classicSectorOrder: CLASSIC_SECTOR_ORDER,
  };
}
