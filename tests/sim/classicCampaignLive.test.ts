/**
 * Wave 2D — Classic 10-Stage Campaign live simulation gates.
 *
 * Synthetic gate (always in CI, zero ROM bytes): a 512 KiB *Fire Shark* image is synthesized in memory,
 * decoded by `parseFireSharkRom`, overlaid by `buildClassicCampaignRegistry`, and flown by a deterministic
 * firing pilot through `classic_s1`'s `scroll_map` into the Boss spawn (zero NaN, bit-identical across two
 * independent runs), with a mid-stage clone / serialize / deserialize / hash round-trip, and then through the
 * whole arc `classic_s1 -> classic_s2 -> ... -> classic_s10 -> Victory`.
 *
 * Live gate (`it.skipIf`, only when the player's own ROM sits at `FIRE_SHARK_ROM_PATH`, defaulting to
 * `/home/ahirice/Downloads/Fire Shark (Europe).zip`): Stage 1 for 3,000 ticks (authentic spline squadrons,
 * linked heavy vehicles, zero NaN / crash), two independent 1,200-tick runs with a bit-identical
 * `computeStateHash` (the schema-driven `hashWorldState`), and 180 ticks of every one of the 10 real stages.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_SECTOR_ORDER,
  CLASSIC_STAGE_META,
  CLASSIC_TOTAL_SCROLL_PX,
  TILEMAP_ROW_HEIGHT_PX,
  buildClassicCampaignRegistry,
} from '@content/romImport/classicCampaignBuilder';
import {
  FIRE_SHARK_ROM_MIN_BYTES,
  SEMANTIC_TILE_KIND,
  parseFireSharkRom,
  type ParsedFireSharkRom,
} from '@content/romImport/fireSharkRomParser';
import { extractRomFromBytes } from '@content/romImport/zipReader';
import { CONTENT_REGISTRY } from '@content/registry';
import type { RetrofitCommand } from '@content/saveTypes';
import {
  isClassicSectorId,
  type BossId,
  type ClassicSectorId,
  type ContentRegistry,
  type ScrollMapSegmentDef,
  type SectorDef,
} from '@content/types';
import { BOSS_RESERVED_SLOTS, FX_SCALE, PLAYFIELD_H_FX, PLAYFIELD_W_FX } from '@sim/constants';
import { stepWorld } from '@sim/step';
import type { EnemySlot } from '@sim/state/pools';
import {
  cloneWorldState,
  computeStateHash,
  createWorldState,
  deserializeWorldState,
  serializeWorldState,
  type WorldState,
} from '@sim/state/world';
import { applyRetrofitCommand, resolvePlayerLoadout } from '@sim/systems/progression';
import { initSectorTimeline } from '@sim/systems/timeline';
import { campaignBotInput, createStarterPilotLoadout } from './bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const LOCAL_ROM = process.env.FIRE_SHARK_ROM_PATH ?? '/home/ahirice/Downloads/Fire Shark (Europe).zip';
const hasLocalRom = existsSync(LOCAL_ROM);

const LAST_SECTOR_INDEX = CLASSIC_SECTOR_ORDER.length - 1;
const STEP_OPTS = { maxSectorIndex: LAST_SECTOR_INDEX } as const;
/** Generous hull envelope: authored spline entries (-20..290 px x, -32..417 px y) plus cull margins. */
const COORD_LIMIT_X_FX = PLAYFIELD_W_FX + 256 * FX_SCALE;
const COORD_LIMIT_Y_FX = PLAYFIELD_H_FX + 256 * FX_SCALE;
const HEAVY_HULL_IDS: ReadonlySet<string> = new Set(['enemy_heavy_landship', 'enemy_heavy_cruiser', 'enemy_super_bomber']);
/** Turret-linked heavy vehicles (flying fortresses carry no ground turret sockets). */
const LINKED_VEHICLE_IDS: ReadonlySet<string> = new Set(['enemy_heavy_landship', 'enemy_heavy_cruiser']);
const CUSTOM_SPLINE_ID = /^custom:\d+$/;

/* --- Synthetic 512 KiB Fire Shark ROM (clean-room byte layout) --- */

const ROM_TITLE_DOMESTIC = 0x120;
const ROM_TITLE_OVERSEAS = 0x140;
const ROM_SERIAL = 0x180;
const ROM_CHECKSUM = 0x18e;
const ROM_TILEMAP = 0x0_dae0;
const ROM_TILEMAP_ROWS = 3_839;
const ROM_TILEMAP_COLS = 20;
const ROM_TRIGGERS = 0x04f28;
const ROM_TRIGGER_RECORD = 12;
const ROM_SPAWNS = 0x0206e0;
const ROM_ENEMY_TABLE = 0x05d74;
const ROM_ENEMY_RECORD = 32;
const ROM_ENEMY_CLASS_COUNT = 70;
const ROM_MOVE_INDEX = 0x0281e0;
const ROM_MOVE_SEQUENCE = 0x0287e0;
const ROM_SPLINE_STRIDE = 16;
const ROM_SPLINE_COUNT = 768;
const ROM_GROUND_FLAG = 0x800;
const ROM_SYNC_COL = 0xffff;
const ROM_CLASS_HEAVY_MIN = 0x40;
const STAGE_SCROLL_ROWS = 768;
const STAGE_METATILE_ROWS = 384;
/** Every eighth spline slot is empty (straight entry); the rest carry three legs. */
const EMPTY_SPLINE_PERIOD = 8;
/** Formation class (hp 1, slow -> torpedo bomber) and the shared path of its two biplane flocks. */
const FLOCK_CLASS = 1;
const FLOCK_PATH = 74;
/** Rows of the per-stage heavy set pieces: a flying fortress, a ground vehicle and the in-band Mini-Boss. */
const FLYING_HEAVY_ROW = 200;
const GROUND_HEAVY_ROW = 480;
const MINI_BOSS_ROW = 540;

function writeText(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >> 8) & 0xff;
  bytes[offset + 1] = value & 0xff;
}

interface SpawnRecord {
  readonly row: number;
  readonly col: number;
  readonly enemyClass: number;
  readonly subType: number;
  readonly param: number;
}

/**
 * Air squadrons on authentic-looking three-leg splines, scrolling-layer emplacements and vehicles,
 * destructible landmarks, pathless stage markers, multi-section heavy hulls and a post-campaign filler.
 */
function syntheticSpawnRecords(): SpawnRecord[] {
  const records: SpawnRecord[] = [];
  const air = (row: number, enemyClass: number, path: number, subType = 0): void => {
    records.push({ row, col: 10, enemyClass, subType, param: path });
  };
  const ground = (row: number, enemyClass: number, groundX: number, subType = 0): void => {
    records.push({ row, col: 0, enemyClass, subType, param: ROM_GROUND_FLAG | groundX });
  };
  for (let stage = 0; stage < CLASSIC_SECTOR_ORDER.length; stage++) {
    const base = stage * STAGE_SCROLL_ROWS;
    records.push({ row: base, col: ROM_SYNC_COL, enemyClass: 0, subType: 0, param: 0 });
    // Squadron: four identical biplanes four rows apart on one path -> a single tracked formation.
    for (let i = 0; i < 4; i++) air(base + 60 + i * 4, FLOCK_CLASS, FLOCK_PATH);
    // Second flock (6 members) beside the flying fortress so a formation, spline legs and linked
    // turret pods all share the field for the mid-stage snapshot round-trip.
    for (let i = 0; i < 6; i++) air(base + FLYING_HEAVY_ROW - 24 + i * 4, FLOCK_CLASS, FLOCK_PATH);
    // Scrolling layer: static emplacements and mobile vehicles alternate down the map.
    for (let row = 40; row < STAGE_SCROLL_ROWS; row += 80) ground(base + row, 5, row % 320);
    for (let row = 90; row < STAGE_SCROLL_ROWS; row += 80) ground(base + row, 3, (row * 2) % 320);
    // Destructible landmark (sub-type >= 0xC0) and a pathless air stage marker (never an enemy).
    ground(base + 150, 2, 200, 0xc0);
    air(base + 320, FLOCK_CLASS, 800);
    // Air ladder samples on consecutive paths (some empty -> straight entry from the hardware x).
    for (let k = 0; k < 16; k++) air(base + 100 + k * 40, k % 5, 100 + k);
    // Heavies: a flying fortress outside the peak band, a ground-layer vehicle, and the in-band
    // Mini-Boss whose same-row duplicate record collapses into one hull.
    air(base + FLYING_HEAVY_ROW, ROM_CLASS_HEAVY_MIN, 201);
    ground(base + GROUND_HEAVY_ROW, ROM_CLASS_HEAVY_MIN + 4, 160);
    air(base + MINI_BOSS_ROW, ROM_CLASS_HEAVY_MIN + 5, 202);
    air(base + MINI_BOSS_ROW, ROM_CLASS_HEAVY_MIN + 6, 202);
  }
  records.push({ row: 8_000, col: 10, enemyClass: 1, subType: 0, param: 10 });
  return records.sort((a, b) => a.row - b.row || a.enemyClass - b.enemyClass);
}

function buildSyntheticRom(): Uint8Array {
  const rom = new Uint8Array(FIRE_SHARK_ROM_MIN_BYTES);
  writeText(rom, 0x100, 'SEGA GENESIS    ');
  writeText(rom, ROM_TITLE_DOMESTIC, 'SAME! SAME! SAME!');
  writeText(rom, ROM_TITLE_OVERSEAS, '                FIRE SHARK');
  writeText(rom, ROM_SERIAL, 'GM T-00000 -00');
  writeU16(rom, ROM_CHECKSUM, 0x1234);
  // Ground tilemap: four raw tile bands per stage (10 / 4 / 3 / 3 columns), H-flipped past column 10.
  for (let row = 0; row < ROM_TILEMAP_ROWS; row++) {
    const base = ((row / STAGE_METATILE_ROWS) | 0) * 7;
    for (let col = 0; col < ROM_TILEMAP_COLS; col++) {
      const band = col < 10 ? 0 : col < 14 ? 1 : col < 17 ? 2 : 3;
      rom[ROM_TILEMAP + row * ROM_TILEMAP_COLS + col] = ((base + band) & 0x7f) | (col >= 10 ? 0x80 : 0);
    }
  }
  // Biome triggers: two per stage, terminated by the sentinel row.
  for (let stage = 0; stage < CLASSIC_SECTOR_ORDER.length; stage++) {
    for (let k = 0; k < 2; k++) {
      const offset = ROM_TRIGGERS + (stage * 2 + k) * ROM_TRIGGER_RECORD;
      writeU16(rom, offset, 0xc000);
      writeU16(rom, offset + 8, k);
      writeU16(rom, offset + 10, stage * STAGE_SCROLL_ROWS + k * 384);
    }
  }
  writeU16(rom, ROM_TRIGGERS + CLASSIC_SECTOR_ORDER.length * 2 * ROM_TRIGGER_RECORD + 10, 0x8000);
  // Enemy classes: a hit-point / speed ladder, a static emplacement, an HP-word heavy and set-piece classes.
  for (let c = 0; c < ROM_ENEMY_CLASS_COUNT; c++) {
    const record = ROM_ENEMY_TABLE + c * ROM_ENEMY_RECORD;
    writeU16(rom, record, c === 6 ? 0x10 : c === 5 ? 0 : c % 5);
    writeU16(rom, record + 2, 0x6000);
    writeU16(rom, record + 4, c === 5 ? 0 : c % 2 === 0 ? 0x6000 : 0x2000);
  }
  // Splines: every eighth slot is empty; the rest fly three legs (move+fire, pause, move) then END.
  // Entry edges rotate through top (-32 px, heading down), left (-20 px, right), right (290 px, left)
  // and bottom (417 px, up) in 2-px Mega Drive screen units.
  for (let i = 0; i < ROM_SPLINE_COUNT; i++) {
    const seq = ROM_MOVE_SEQUENCE + i * ROM_SPLINE_STRIDE;
    writeU16(rom, ROM_MOVE_INDEX + i * 2, i * ROM_SPLINE_STRIDE);
    const edge = i % 7;
    const xUnit = edge === 0 ? 244 : edge === 1 ? 172 : 16 + (i % 128);
    const yUnit = edge === 2 ? 130 : 246;
    writeU16(rom, seq, xUnit << 8);
    writeU16(rom, seq + 2, yUnit << 8);
    if (i % EMPTY_SPLINE_PERIOD === 0) continue;
    const entryHeading = edge === 0 ? 0 : edge === 1 ? 512 : edge === 2 ? 768 : 256;
    rom[seq + 4] = 0x40 | (entryHeading >> 4);
    rom[seq + 5] = 48;
    rom[seq + 6] = 0x80 | (entryHeading >> 4);
    rom[seq + 7] = 24;
    rom[seq + 8] = 0x40 | ((i % 2 === 0 ? 512 : 0) >> 4);
    rom[seq + 9] = 40;
    rom[seq + 10] = 0xc0;
  }
  // Spawn table in scroll-row order; trailing zeros terminate it.
  syntheticSpawnRecords().forEach((spawn, i) => {
    const offset = ROM_SPAWNS + i * 8;
    writeU16(rom, offset, spawn.row);
    writeU16(rom, offset + 2, spawn.col);
    writeU16(rom, offset + 4, (spawn.enemyClass << 8) | spawn.subType);
    writeU16(rom, offset + 6, spawn.param);
  });
  return rom;
}

/* --- Registry / world factories --- */

function classicRegistryFromRom(bytes: Uint8Array): { parsed: ParsedFireSharkRom; registry: ContentRegistry } {
  const parsed = parseFireSharkRom(bytes);
  return { parsed, registry: buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY) };
}

function scrollMapOf(registry: ContentRegistry, sectorId: ClassicSectorId): ScrollMapSegmentDef {
  const [first] = registry.classicSectors![sectorId].segments;
  if (first === undefined || first.kind !== 'scroll_map') throw new Error(`${sectorId} missing scroll_map`);
  return first;
}

/**
 * Deep life reserve for the survey pilot: the ROM wave tables are far denser than anything the Campaign
 * bot was balanced against, and the gate is about the simulation surviving the campaign, not about the
 * pilot clearing it on stock lives.
 */
const SURVEY_LIVES = 999;

/** Launches `sectorId` (stage index `sectorIndex`) as a solo Spread survey run on the given registry. */
function launchClassicWorld(registry: ContentRegistry, sectorIndex: number): WorldState {
  const sectorId = CLASSIC_SECTOR_ORDER[sectorIndex]!;
  const loadout = resolvePlayerLoadout(createStarterPilotLoadout('wpn_spread'), registry);
  const world = createWorldState({
    contentHash: registry.contentHash,
    runSeed: 20261207,
    mode: 'solo',
    sectorId,
    sectorIndex,
    loadouts: [loadout, null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: 0,
    rules: { maxWeaponLevel: 6, startSectorIndex: sectorIndex, maxSectorIndex: LAST_SECTOR_INDEX },
  });
  initSectorTimeline(world, sectorId, sectorIndex, registry);
  world.players[0].lives = SURVEY_LIVES;
  return world;
}

/** Firing pilot: the reusable pure-integer `mastered` Campaign AI bot (always fires, evades, bombs). */
function pilotInput(world: WorldState): number {
  return campaignBotInput('mastered', world, 0);
}

/* --- World invariants --- */

function collectNonFinite(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push(path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => collectNonFinite(item, `${path}[${i}]`, out));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectNonFinite(item, `${path}.${key}`, out);
  }
}

/** Every number in the authoritative schema (players, boss, timeline, economy, offers, pools) is finite. */
function expectFiniteWorld(world: WorldState, label: string): void {
  const offending: string[] = [];
  collectNonFinite(serializeWorldState(world), 'world', offending);
  expect(offending, label).toEqual([]);
}

interface StageStats {
  spawned: number;
  splineSpawned: number;
  formationSpawned: number;
  heavyHulls: number;
  /** Subset of `heavyHulls` that rolls twin `enemy_heavy_turret` pods. */
  linkedHulls: number;
  linkedMounts: number;
  onScreen: number;
  maxActive: number;
}

/**
 * Per-tick enemy observer: counts distinct spawns by kind and enforces the live invariants after every
 * step — valid `EnemyId`, finite in-envelope coordinates, `custom:N` spline keys, and every linked
 * turret pod welded to a living hull at its authored offset.
 */
class EnemyObserver {
  readonly stats: StageStats = { spawned: 0, splineSpawned: 0, formationSpawned: 0, heavyHulls: 0, linkedHulls: 0, linkedMounts: 0, onScreen: 0, maxActive: 0 };
  private readonly seen = new Set<number>();
  private readonly onScreenSeen = new Set<number>();
  private readonly byUid = new Map<number, EnemySlot>();

  observe(world: WorldState, registry: ContentRegistry, label: string): void {
    const pool = world.pools.enemies;
    this.byUid.clear();
    for (const e of pool) if (e.active && e.bossPartId === null) this.byUid.set(e.uid, e);
    let active = 0;
    for (let i = BOSS_RESERVED_SLOTS; i < pool.length; i++) {
      const e = pool[i]!;
      if (!e.active) continue;
      active += 1;
      const where = `${label} tick=${world.tick} uid=${e.uid} (${e.enemyId})`;
      if (e.parentEnemyUid >= 0) {
        const parent = this.byUid.get(e.parentEnemyUid);
        if (parent === undefined) throw new Error(`${where}: linked turret mount orphaned (parent uid ${e.parentEnemyUid})`);
        if (e.x !== parent.x + e.mountOffsetXFx || e.y !== parent.y + e.mountOffsetYFx) {
          throw new Error(`${where}: turret mount drifted from hull uid ${parent.uid}`);
        }
        if (!this.seen.has(e.uid)) {
          this.seen.add(e.uid);
          this.stats.linkedMounts += 1;
        }
      }
      if (!this.seen.has(e.uid)) {
        this.seen.add(e.uid);
        this.stats.spawned += 1;
        if (e.enemyId === null || !(e.enemyId in registry.enemies)) throw new Error(`${where}: unknown EnemyId`);
        if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) throw new Error(`${where}: non-finite spawn coordinates`);
        if (e.x < -COORD_LIMIT_X_FX || e.x > COORD_LIMIT_X_FX || e.y < -COORD_LIMIT_Y_FX || e.y > COORD_LIMIT_Y_FX) {
          throw new Error(`${where}: spawn coordinates out of envelope (${e.x}, ${e.y})`);
        }
        if (e.path === 'spline') {
          this.stats.splineSpawned += 1;
          if (!CUSTOM_SPLINE_ID.test(e.splinePathKey)) throw new Error(`${where}: spline without a custom:N path ("${e.splinePathKey}")`);
        }
        if (e.formationId > 0) this.stats.formationSpawned += 1;
        if (e.enemyId !== null && HEAVY_HULL_IDS.has(e.enemyId)) this.stats.heavyHulls += 1;
        if (e.enemyId !== null && LINKED_VEHICLE_IDS.has(e.enemyId)) this.stats.linkedHulls += 1;
      }
      if (e.x >= 0 && e.x <= PLAYFIELD_W_FX && e.y >= 0 && e.y <= PLAYFIELD_H_FX && !this.onScreenSeen.has(e.uid)) {
        this.onScreenSeen.add(e.uid);
        this.stats.onScreen += 1;
      }
    }
    if (active > this.stats.maxActive) this.stats.maxActive = active;
  }
}

/* --- Campaign driver --- */

/** Auto-resolves every open Retrofit / Hades draft with `pick_0`; returns false when nothing progressed. */
function resolveRetrofitOffers(world: WorldState, registry: ContentRegistry, commands: RetrofitCommand[]): boolean {
  let progressed = false;
  while (world.phase === 'RetrofitOffer' && world.retrofitOffer.active) {
    const hasChoice = world.retrofitOffer.options[0].length > 0 || world.retrofitOffer.draftOptions[0].length > 0;
    if (!world.retrofitOffer.confirmed[0] && hasChoice) {
      const cmd: RetrofitCommand = { atTick: world.tick, pilot: 0, action: 'pick_0' };
      if (!applyRetrofitCommand(world, cmd, registry)) break;
      commands.push(cmd);
      progressed = true;
      continue;
    }
    break;
  }
  return progressed;
}

/** Zeroes every active boss part (entry skipped) and settles the kill on the next tick. */
function defeatActiveBoss(world: WorldState, registry: ContentRegistry): void {
  world.boss.entryRemainingTicks = 0;
  for (let i = 0; i < BOSS_RESERVED_SLOTS; i++) {
    const slot = world.pools.enemies[i]!;
    if (slot.active && slot.bossPartId !== null) slot.hpSub = 0;
  }
  stepWorld(world, 0, 0, registry, STEP_OPTS);
}

interface ClassicRunResult {
  readonly world: WorldState;
  readonly visited: readonly ClassicSectorId[];
  readonly bossIds: readonly BossId[];
  readonly retrofitCommands: readonly RetrofitCommand[];
  readonly stats: StageStats;
}

/**
 * Flies the full Classic campaign from stage `startIndex` with the firing pilot, defeating every boss
 * on spawn, until Victory / GameOver or `maxTicks`. Checks the live enemy invariants after every step
 * and the finite-world invariant every 128 ticks.
 */
function runClassicCampaign(registry: ContentRegistry, startIndex: number, maxTicks: number): ClassicRunResult {
  const world = launchClassicWorld(registry, startIndex);
  const observer = new EnemyObserver();
  const visited: ClassicSectorId[] = [CLASSIC_SECTOR_ORDER[startIndex]!];
  const bossIds: BossId[] = [];
  const retrofitCommands: RetrofitCommand[] = [];
  let bossRecorded = false;
  const trackSector = (): void => {
    const sectorId = world.timeline.sectorId;
    if (!isClassicSectorId(sectorId)) throw new Error(`Classic campaign left the overlay into ${sectorId}`);
    if (visited[visited.length - 1] !== sectorId) {
      visited.push(sectorId);
      bossRecorded = false;
    }
  };
  for (let guard = 0; guard < maxTicks && world.phase !== 'Victory' && world.phase !== 'GameOver'; guard++) {
    if (world.phase === 'RetrofitOffer') {
      if (!resolveRetrofitOffers(world, registry, retrofitCommands)) break;
      continue;
    }
    if (world.phase !== 'Playing') break;
    if (world.boss.active) {
      if (!bossRecorded) {
        bossRecorded = true;
        if (world.boss.bossId === null) throw new Error(`active boss without an id in ${world.timeline.sectorId}`);
        bossIds.push(world.boss.bossId);
      }
      defeatActiveBoss(world, registry);
    } else {
      stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
    }
    trackSector();
    observer.observe(world, registry, world.timeline.sectorId);
    if (world.tick % 128 === 0) expectFiniteWorld(world, `${world.timeline.sectorId} tick=${world.tick}`);
  }
  expectFiniteWorld(world, 'campaign end');
  return { world, visited, bossIds, retrofitCommands, stats: observer.stats };
}

/* ------------------------------------------------------------------ */
/* 1. Synthetic ROM — Stage 1 through scroll_map into the Boss spawn  */
/* ------------------------------------------------------------------ */

describe('Classic 10-stage campaign — synthetic Fire Shark ROM (CI)', () => {
  const synthetic = classicRegistryFromRom(buildSyntheticRom());

  it('parses the synthetic 512 KiB image into a 10-stage [scroll_map, boss] overlay with 20 x N tilemaps and linked heavies', () => {
    const { parsed, registry } = synthetic;
    expect(parsed.byteLength).toBe(FIRE_SHARK_ROM_MIN_BYTES);
    expect(parsed.romTitle).toBe('FIRE SHARK');
    expect(parsed.stages).toHaveLength(10);
    expect(parsed.splines).toHaveLength(768);
    expect(parsed.splines.some((s) => s.steps.length === 0)).toBe(true);
    expect(parsed.spawns.every((spawn) => spawn.stageIndex <= 9)).toBe(true);
    expect(registry.contentHash).not.toBe(CONTENT_REGISTRY.contentHash);
    expect(registry.classicSectorOrder).toEqual([...CLASSIC_SECTOR_ORDER]);
    for (const [stageIndex, sectorId] of CLASSIC_SECTOR_ORDER.entries()) {
      const sector: SectorDef<ClassicSectorId> = registry.classicSectors![sectorId];
      expect(sector.segments.map((s) => s.kind), sectorId).toEqual(['scroll_map', 'boss']);
      const scrollMap = scrollMapOf(registry, sectorId);
      expect(scrollMap.totalScrollPx, sectorId).toBe(CLASSIC_TOTAL_SCROLL_PX);
      expect(scrollMap.events.length, sectorId).toBeGreaterThanOrEqual(40);
      expect(scrollMap.events.filter((e) => e.path === 'spline').length, sectorId).toBeGreaterThanOrEqual(10);
      // Turret-linked ground vehicles: the row-480 set piece everywhere, plus the in-band Mini-Boss
      // record (which flies as a turret-less fortress in the sky citadel, so Stage 10 fields only one).
      const linkedVehicles = scrollMap.events.filter((e) => e.linkedTurrets !== undefined);
      expect(linkedVehicles.length, sectorId).toBe(sectorId === 'classic_s10' ? 1 : 2);
      const isWater = CLASSIC_STAGE_META[stageIndex]!.biomeId === 'sec_2_azure_armada';
      for (const vehicle of linkedVehicles) {
        expect(vehicle.enemyId, sectorId).toBe(isWater ? 'enemy_heavy_cruiser' : 'enemy_heavy_landship');
        expect(vehicle.linkedTurrets, sectorId).toEqual(
          isWater
            ? [
                { offsetXFx: 0, offsetYFx: -3_712 },
                { offsetXFx: 0, offsetYFx: 2_816 },
              ]
            : [
                { offsetXFx: 0, offsetYFx: -1_536 },
                { offsetXFx: 0, offsetYFx: 1_280 },
              ],
        );
      }
      for (const bomber of scrollMap.events.filter((e) => e.enemyId === 'enemy_super_bomber')) {
        expect(bomber.linkedTurrets, sectorId).toBeUndefined();
      }
      expect(scrollMap.events.filter((e) => e.isMiniBoss === true), sectorId).toHaveLength(1);
      expect(scrollMap.events.filter((e) => e.formationId !== undefined).length, sectorId).toBeGreaterThanOrEqual(4);
      expect(sector.tilemap?.cols, sectorId).toBe(20);
      expect(sector.tilemap?.rows, sectorId).toBe(parsed.stages[stageIndex]!.rowCount);
      expect(sector.tilemap?.tiles, sectorId).toHaveLength(sector.tilemap!.rows * 20);
      expect(sector.tilemap?.tiles.every((t) => (t & 0x7f) <= SEMANTIC_TILE_KIND.FORTRESS_WALL), sectorId).toBe(true);
      // One metatile row spans exactly two ROM scroll rows; only the parser's truncated final stage
      // tail (3839 rows over 10 x 384) falls up to one row short of the full scroll span.
      expect(sector.tilemap?.rowHeightPx, sectorId).toBe(TILEMAP_ROW_HEIGHT_PX);
      expect(CLASSIC_TOTAL_SCROLL_PX - sector.tilemap!.rows * sector.tilemap!.rowHeightPx, sectorId).toBeLessThanOrEqual(TILEMAP_ROW_HEIGHT_PX);
    }
  });

  it('flies classic_s1 through the whole scroll_map into the Boss spawn with zero NaN, bit-identical across two independent runs', { timeout: 120_000 }, () => {
    const { registry } = synthetic;
    const sectorId = CLASSIC_SECTOR_ORDER[0]!;
    const scrollMap = scrollMapOf(registry, sectorId);
    const run = (): { world: WorldState; observer: EnemyObserver; bossSpawnTick: number; dispatched: number } => {
      const world = launchClassicWorld(registry, 0);
      const observer = new EnemyObserver();
      expect([world.timeline.sectorId, world.timeline.sectorIndex, world.timeline.segmentKind, world.phase]).toEqual([sectorId, 0, 'scroll_map', 'Playing']);
      let bossSpawnTick = -1;
      let dispatched = 0;
      while (!world.boss.active && world.phase === 'Playing' && world.tick < CLASSIC_TOTAL_SCROLL_PX + 600) {
        stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
        observer.observe(world, registry, sectorId);
        if (world.tick % 64 === 0) expectFiniteWorld(world, `${sectorId} tick=${world.tick}`);
        // `enterSegment` resets the scroll cursors on the boss hand-over, so sample them before it.
        if (world.timeline.segmentKind === 'scroll_map') dispatched = world.timeline.scrollSpawnCursor;
        if (world.boss.active) bossSpawnTick = world.tick;
      }
      expectFiniteWorld(world, `${sectorId} boss spawn`);
      return { world, observer, bossSpawnTick, dispatched };
    };
    const first = run();
    const second = run();

    // The map hands over after exactly CLASSIC_TOTAL_SCROLL_PX scroll ticks; only hit-stop ticks
    // (bomb detonations / kills) can pad the world tick in between.
    expect(first.bossSpawnTick).toBeGreaterThanOrEqual(CLASSIC_TOTAL_SCROLL_PX + 1);
    expect(first.bossSpawnTick).toBeLessThanOrEqual(CLASSIC_TOTAL_SCROLL_PX + 1 + 2_000);
    for (const { world, dispatched } of [first, second]) {
      expect(world.phase).toBe('Playing');
      expect(world.boss.active).toBe(true);
      expect(world.boss.bossId).toBe(CLASSIC_STAGE_META[0]!.bossId);
      expect(world.timeline.segmentKind).toBe('boss');
      expect(world.timeline.isBossSegment).toBe(true);
      expect(world.timeline.segmentIndex).toBe(1);
      expect(world.timeline.segmentScrollPxFx).toBe(0);
      expect(world.timeline.scrollSpawnCursor).toBe(0);
      // Every authored wave of the map was dispatched before the hand-over.
      expect(dispatched).toBe(scrollMap.events.length);
      expect(world.timeline.totalScrollPxFx).toBeGreaterThanOrEqual(CLASSIC_TOTAL_SCROLL_PX * FX_SCALE);
    }
    // Authentic wave table: spline squadrons, formations and linked heavy vehicles all reached the field.
    expect(first.observer.stats.spawned).toBeGreaterThanOrEqual(40);
    expect(first.observer.stats.splineSpawned).toBeGreaterThanOrEqual(20);
    expect(first.observer.stats.formationSpawned).toBeGreaterThanOrEqual(4);
    expect(first.observer.stats.heavyHulls).toBeGreaterThanOrEqual(2);
    expect(first.observer.stats.linkedMounts).toBeGreaterThanOrEqual(4);
    expect(first.observer.stats.onScreen).toBeGreaterThan(0);
    expect(first.observer.stats).toEqual(second.observer.stats);
    expect(computeStateHash(first.world)).toBe(computeStateHash(second.world));
    expect(serializeWorldState(first.world)).toEqual(serializeWorldState(second.world));
  });

  it('clone / serialize / deserialize / restore / hash round-trip mid-Classic-stage and continue bit-identically', () => {
    const { registry } = synthetic;
    const sectorId = CLASSIC_SECTOR_ORDER[0]!;
    const world = launchClassicWorld(registry, 0);
    // Advance until a spline flyer and a linked heavy hull with welded turret pods share the field
    // (the row-540 Mini-Boss vehicle rolls in on the same scroll row as its flock).
    let snapshotTick = -1;
    for (let tick = 0; tick < 4_600 && snapshotTick < 0; tick++) {
      stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
      const live = world.pools.enemies.filter((e) => e.active && e.bossPartId === null);
      const spliners = live.filter((e) => e.path === 'spline');
      const mounts = live.filter((e) => e.parentEnemyUid >= 0);
      if (spliners.length >= 1 && mounts.length >= 2) {
        snapshotTick = world.tick;
      }
    }
    expect(snapshotTick).toBeGreaterThan(0);
    expect(world.timeline.segmentKind).toBe('scroll_map');
    expect(world.timeline.sectorId).toBe(sectorId);
    const hash = computeStateHash(world);
    const serialized = serializeWorldState(world);

    const clone = cloneWorldState(world);
    expect(clone).not.toBe(world);
    expect(computeStateHash(clone)).toBe(hash);
    expect(serializeWorldState(clone)).toEqual(serialized);

    const json = JSON.parse(JSON.stringify(serialized)) as unknown;
    const restored = deserializeWorldState(json);
    expect(computeStateHash(restored)).toBe(hash);
    expect(serializeWorldState(restored)).toEqual(serialized);
    expect(restored.timeline.sectorId).toBe(sectorId);

    // Continuing the restored copy is bit-identical to continuing the original.
    for (let tick = 0; tick < 120; tick++) {
      const mask = pilotInput(world);
      stepWorld(world, mask, 0, registry, STEP_OPTS);
      stepWorld(restored, mask, 0, registry, STEP_OPTS);
    }
    expect(world.tick).toBe(snapshotTick + 120);
    expect(computeStateHash(restored)).toBe(computeStateHash(world));
    expect(serializeWorldState(restored)).toEqual(serializeWorldState(world));
    expectFiniteWorld(world, 'round-trip continuation');
  });

  it('advances classic_s1 -> classic_s2 -> ... -> classic_s10 -> Victory cleanly, bit-identical across two independent runs', { timeout: 180_000 }, () => {
    const { registry } = synthetic;
    const result = runClassicCampaign(registry, 0, 80_000);
    const { world } = result;
    expect(world.phase, `tick=${world.tick} sector=${world.timeline.sectorId} deaths=${world.players[0].stats.deaths}`).toBe('Victory');
    expect(result.visited).toEqual([...CLASSIC_SECTOR_ORDER]);
    expect(result.bossIds).toEqual(CLASSIC_STAGE_META.map((meta) => meta.bossId));
    expect(world.timeline.sectorIndex).toBe(LAST_SECTOR_INDEX);
    expect(world.timeline.sectorId).toBe(CLASSIC_SECTOR_ORDER[LAST_SECTOR_INDEX]);
    expect(world.boss.defeated).toBe(true);
    expect(world.boss.timedOut).toBe(false);
    expect(world.economy.trueClear).toBe(true);
    expect(world.economy.bankedRewards.trueClear).toBe(true);
    expect([...world.economy.bankedRewards.clearedBossIds].sort()).toEqual([...new Set(CLASSIC_STAGE_META.map((m) => m.bossId))].sort());
    // Nine post-boss drafts (one per non-final stage) plus the Stage 2 / 5 / 8 Zeppelin crates.
    expect(result.retrofitCommands.length).toBeGreaterThanOrEqual(9);
    expect(result.retrofitCommands.every((cmd) => cmd.action === 'pick_0' && cmd.pilot === 0)).toBe(true);
    expect(world.players[0].stats.kills).toBeGreaterThan(0);
    expect(world.players[0].stats.deaths).toBeLessThan(SURVEY_LIVES);
    expect(world.players[0].status).toBe('Alive');
    expect(result.stats.spawned).toBeGreaterThanOrEqual(300);
    expect(result.stats.splineSpawned).toBeGreaterThanOrEqual(100);
    expect(result.stats.heavyHulls).toBeGreaterThanOrEqual(20);
    expect(result.stats.linkedHulls).toBeGreaterThanOrEqual(10);
    // Every turret-linked vehicle welds exactly two pods; flying fortresses carry none.
    expect(result.stats.linkedMounts).toBe(result.stats.linkedHulls * 2);
    expect(result.stats.formationSpawned).toBeGreaterThanOrEqual(40);
    expect(result.stats.onScreen).toBeGreaterThan(0);

    // The whole 10-stage arc is a pure function of the ROM and the pilot policy.
    const twin = runClassicCampaign(registry, 0, 80_000);
    expect(twin.world.phase).toBe('Victory');
    expect(twin.world.tick).toBe(world.tick);
    expect(twin.visited).toEqual(result.visited);
    expect(twin.bossIds).toEqual(result.bossIds);
    expect(twin.retrofitCommands).toEqual(result.retrofitCommands);
    expect(twin.stats).toEqual(result.stats);
    expect(computeStateHash(twin.world)).toBe(computeStateHash(world));
    expect(serializeWorldState(twin.world)).toEqual(serializeWorldState(world));
  });
});

/* ------------------------------------------------------------------ */
/* 2. Live local Fire Shark (Europe) ROM                               */
/* ------------------------------------------------------------------ */

describe('Classic 10-stage campaign — live local Fire Shark (Europe) ROM', () => {
  const live = hasLocalRom ? classicRegistryFromRom(extractRomFromBytes(new Uint8Array(readFileSync(LOCAL_ROM))).bytes) : null;

  it.skipIf(!hasLocalRom)('flies Stage 1 for 3,000 ticks: authentic spline enemies, linked heavy vehicles, zero NaN', { timeout: 120_000 }, () => {
    const { registry } = live!;
    const sectorId = CLASSIC_SECTOR_ORDER[0]!;
    const world = launchClassicWorld(registry, 0);
    const observer = new EnemyObserver();
    const flyUntil = (toTick: number): void => {
      while (world.tick < toTick && world.phase === 'Playing') {
        stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
        observer.observe(world, registry, sectorId);
        if (world.tick % 64 === 0) expectFiniteWorld(world, `${sectorId} tick=${world.tick}`);
      }
    };
    flyUntil(3_000);
    expectFiniteWorld(world, `${sectorId} tick=3000`);
    expect(world.phase).toBe('Playing');
    expect(world.timeline.sectorId).toBe(sectorId);
    expect(world.timeline.segmentKind).toBe('scroll_map');
    expect(world.timeline.sectorIndex).toBe(0);
    expect(world.tick).toBe(3_000);
    expect(observer.stats.spawned).toBeGreaterThanOrEqual(50);
    expect(observer.stats.splineSpawned).toBeGreaterThanOrEqual(50);
    expect(observer.stats.formationSpawned).toBeGreaterThan(0);
    expect(observer.stats.onScreen).toBeGreaterThan(0);
    // Stage 1's two linked heavy vehicles roll in at scroll rows 556 / 604: keep flying until both
    // hulls and their welded twin turret pods have been on the field (the observer checks the weld every tick).
    const heaviesAfterStage = observer.stats.heavyHulls;
    flyUntil(4_200);
    expectFiniteWorld(world, `${sectorId} heavies`);
    expect(world.phase).toBe('Playing');
    expect(observer.stats.heavyHulls).toBeGreaterThanOrEqual(heaviesAfterStage + 2);
    expect(observer.stats.linkedHulls).toBeGreaterThanOrEqual(2);
    expect(observer.stats.linkedMounts).toBe(observer.stats.linkedHulls * 2);
    expect(observer.stats.maxActive).toBeGreaterThan(0);
  });

  it.skipIf(!hasLocalRom)('produces the exact bit-identical hashWorldState across two independent 1,200-tick runs', { timeout: 120_000 }, () => {
    const { registry } = live!;
    const hashes: number[] = [];
    const run = (): WorldState => {
      const world = launchClassicWorld(registry, 0);
      for (let tick = 0; tick < 1_200; tick++) {
        stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
        if (world.tick % 100 === 0) hashes.push(computeStateHash(world));
      }
      return world;
    };
    const a = run();
    const midA = hashes.splice(0);
    const b = run();
    expect(a).not.toBe(b);
    expect(a.phase).toBe('Playing');
    expect(a.tick).toBe(1_200);
    expect(b.tick).toBe(1_200);
    // Byte-exact at every 100-tick checkpoint and at the final tick.
    expect(hashes).toEqual(midA);
    expect(computeStateHash(a)).toBe(computeStateHash(b));
    expect(computeStateHash(a)).toBe(midA[midA.length - 1]);
    expect(serializeWorldState(a)).toEqual(serializeWorldState(b));
    expect(computeStateHash(cloneWorldState(a))).toBe(computeStateHash(a));
    expect(computeStateHash(deserializeWorldState(JSON.parse(JSON.stringify(serializeWorldState(a))) as unknown))).toBe(computeStateHash(a));
    expectFiniteWorld(a, 'live 1,200-tick run');
  });

  it.skipIf(!hasLocalRom)('initializes and flies 180 ticks of all 10 real stages with valid enemies and 20 x N tilemaps', { timeout: 120_000 }, () => {
    const { parsed, registry } = live!;
    let linkedMountsAcrossStages = 0;
    let bomberHullsAcrossStages = 0;
    let splineSpawnedAcrossStages = 0;
    for (const [stageIndex, sectorId] of CLASSIC_SECTOR_ORDER.entries()) {
      const world = launchClassicWorld(registry, stageIndex);
      const observer = new EnemyObserver();
      for (let tick = 0; tick < 180; tick++) {
        stepWorld(world, pilotInput(world), 0, registry, STEP_OPTS);
        observer.observe(world, registry, sectorId);
      }
      expectFiniteWorld(world, sectorId);
      expect(world.phase, sectorId).toBe('Playing');
      expect(world.tick, sectorId).toBe(180);
      expect(world.timeline.sectorId, sectorId).toBe(sectorId);
      expect(world.timeline.sectorIndex, sectorId).toBe(stageIndex);
      expect(world.timeline.segmentKind, sectorId).toBe('scroll_map');
      expect(world.timeline.isBossSegment, sectorId).toBe(false);
      expect(observer.stats.spawned, sectorId).toBeGreaterThan(0);
      expect(observer.stats.splineSpawned, sectorId).toBeGreaterThan(0);
      expect(observer.stats.onScreen, sectorId).toBeGreaterThan(0);
      linkedMountsAcrossStages += observer.stats.linkedMounts;
      bomberHullsAcrossStages += observer.stats.heavyHulls - observer.stats.linkedHulls;
      splineSpawnedAcrossStages += observer.stats.splineSpawned;
      const sector = registry.classicSectors![sectorId];
      expect(sector.tilemap?.cols, sectorId).toBe(20);
      expect(sector.tilemap?.rows, sectorId).toBe(parsed.stages[stageIndex]!.rowCount);
      expect(sector.tilemap?.tiles, sectorId).toHaveLength(sector.tilemap!.rows * 20);
      expect(sector.tilemap?.tiles.every((t) => (t & 0x7f) <= SEMANTIC_TILE_KIND.FORTRESS_WALL), sectorId).toBe(true);
    }
    // Stages 3 and 8 open on a flying fortress inside the first 30 scroll rows: a heavy hull with no
    // ground turret sockets, so no linked pod reaches the field during the opening 180 ticks.
    expect(bomberHullsAcrossStages).toBeGreaterThanOrEqual(2);
    expect(linkedMountsAcrossStages).toBe(0);
    expect(splineSpawnedAcrossStages).toBeGreaterThanOrEqual(50);
  });
});
