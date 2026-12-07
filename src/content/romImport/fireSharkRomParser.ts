// Fire Sharker v0.6 — Clean-room runtime parser for a user-supplied local *Fire Shark* /
// *Same! Same! Same!* Mega Drive ROM (512 KiB).
//
// Pure authored code: zero ROM bytes, extracted tables, or tile dumps live in this repository —
// every value below is decoded at runtime from the player's own file. Zero DOM, zero PixiJS,
// zero Node `fs`, zero `Math.*`; a pure, deterministic function of the input bytes.

export const FIRE_SHARK_ROM_MIN_BYTES = 524_288;

// Mega Drive header (bytes): domestic title, overseas title, serial, checksum.
const HEADER_DOMESTIC_TITLE = 0x120;
const HEADER_OVERSEAS_TITLE = 0x140;
const HEADER_TITLE_BYTES = 0x30;
const HEADER_SERIAL = 0x180;
const HEADER_SERIAL_BYTES = 14;
const HEADER_CHECKSUM = 0x18e;

// Verified tables (bytes).
const TILEMAP_START = 0x0dae0;
const TILEMAP_ROWS = 3_839;
const TILEMAP_COLS = 20;
const TILEMAP_FLIP_BIT = 0x80;
const RAW_TILE_COUNT = 128;
const TRIGGER_TABLE_START = 0x04f28;
const TRIGGER_TABLE_END = 0x05144;
const TRIGGER_RECORD_BYTES = 12;
const TRIGGER_SENTINEL_ROW = 0x8000;
const SPAWN_TABLE_START = 0x0206e0;
const SPAWN_TABLE_END = 0x0281e0;
const SPAWN_RECORD_BYTES = 8;
const SPAWN_SYNC_COL = 0xffff;
const SPAWN_GROUND_FLAG = 0x800;
const ENEMY_TABLE_START = 0x05d74;
const ENEMY_CLASS_COUNT = 70;
const ENEMY_RECORD_BYTES = 32;
const ENEMY_HP_OFFSET = 0x00;
const ENEMY_FLAGS_OFFSET = 0x02;
const ENEMY_SPEED_OFFSET = 0x04;
const MOVE_INDEX_TABLE = 0x0281e0;
const MOVE_SEQUENCE_TABLE = 0x0287e0;
const SPLINE_COUNT = 768;
const SPLINE_MAX_STEPS = 128;
const SPLINE_CMD_MOVE_FIRE = 1;
const SPLINE_CMD_PAUSE = 2;
const SPLINE_CMD_END = 3;
const PAUSE_FALLBACK_TICKS = 8;
// `MOVE_SEQ` headers store the spawn point in 2-px Mega Drive screen units (160 x 112 units for a
// 320 x 224 px screen). ONLY bytes >= 224 (0xE0..0xFF) are negative: values 128..191 are legitimate
// bottom-edge REAR AMBUSH entries (flying up into the playfield from below), NOT off-top spawns.
const MD_SCREEN_UNIT_NEGATIVE = 224;
const MD_SCREEN_UNITS_X = 160;
const MD_SCREEN_UNITS_Y = 112;
/** Fire Sharker playfield size in px; `x0Px` / `y0Px` are expressed in these units. */
const PLAYFIELD_PX_WIDTH = 270;
const PLAYFIELD_PX_HEIGHT = 360;
/** Stage 10 ends cleanly here; later spawn records are post-campaign filler, never imported. */
const SPAWN_MAX_SCROLL_ROW = 7_680;
/** Spawn columns beyond +/-64 are corrupt records; clamp instead of polluting the stage. */
const SPAWN_COL_CLAMP = 64;

/** Number of classic stages the ground tilemap and spawn table are split into. */
export const STAGE_COUNT = 10;
/** Vertical scroll rows (px) per stage; one metatile row spans two scroll rows. */
export const STAGE_SCROLL_ROWS = 768;
export const STAGE_METATILE_ROWS = 384;

export const SEMANTIC_TILE_KIND = {
  WATER_DEEP: 0,
  WATER_SHALLOW: 1,
  COAST_SAND: 2,
  GRASS: 3,
  FOREST: 4,
  ROAD_V: 5,
  ROAD_H: 6,
  BRIDGE: 7,
  CLIFF: 8,
  TARMAC: 9,
  RUNWAY: 10,
  CITY_BLOCK: 11,
  DESERT_SAND: 12,
  ICE_SHEET: 13,
  STEEL_DECK: 14,
  FOUNDRY_FLOOR: 15,
  FORTRESS_WALL: 16,
} as const;

export type SemanticTileKind = (typeof SEMANTIC_TILE_KIND)[keyof typeof SEMANTIC_TILE_KIND];

export const SEMANTIC_TILE_KIND_NAMES: readonly string[] = [
  'water_deep',
  'water_shallow',
  'coast_sand',
  'grass',
  'forest',
  'road_v',
  'road_h',
  'bridge',
  'cliff',
  'tarmac',
  'runway',
  'city_block',
  'desert_sand',
  'ice_sheet',
  'steel_deck',
  'foundry_floor',
  'fortress_wall',
];

export interface ParsedRomBiomeTrigger {
  readonly vdp: number;
  readonly srcHi: number;
  readonly srcLo: number;
  readonly pal: number;
  /** Scroll row (px) at which the palette/graphics load fires. */
  readonly scrollRow: number;
}

export interface ParsedRomSpawn {
  /** Vertical scroll row (px) of the spawn. */
  readonly scrollRow: number;
  /** Signed spawn column (negative = off-screen left). */
  readonly col: number;
  /** Enemy class index into `enemyClasses` (high byte of `etype`). */
  readonly enemyClass: number;
  readonly subType: number;
  /** True for ground-layer (scrolling) entities. */
  readonly isGround: boolean;
  /** Ground x position in raw metatile units (only when `isGround`). */
  readonly groundXRaw: number;
  /** Flight spline index into `splines`, or -1 for straight flight / ground units. */
  readonly pathIndex: number;
  readonly stageIndex: number;
}

export interface ParsedRomSplineStep {
  /** Heading in Angle1024 units (0 = +X right, 256 = +Y down). */
  readonly angle1024: number;
  readonly durationTicks: number;
  readonly fireActive: boolean;
  /** Hold position for this leg; the heading still aims the sprite. */
  readonly pause: boolean;
}

export interface ParsedRomSpline {
  readonly index: number;
  /** Spawn x in Fire Sharker playfield px (270 wide); negative = off the left edge. */
  readonly x0Px: number;
  /** Spawn y in Fire Sharker playfield px (360 tall); negative = above the top edge. */
  readonly y0Px: number;
  readonly steps: readonly ParsedRomSplineStep[];
}

export interface ParsedRomEnemyClass {
  readonly enemyClass: number;
  readonly hpWord: number;
  readonly flagsWord: number;
  readonly speedWord: number;
}

export interface ParsedRomStage {
  readonly stageIndex: number;
  readonly biomeName: string;
  /** First metatile row of the stage inside the 3,839-row ground tilemap. */
  readonly startRow: number;
  readonly rowCount: number;
  readonly scrollRowStart: number;
  /** `rowCount * 20` bytes of `SemanticTileKind | (flip ? 0x80 : 0)`, row-major. */
  readonly tiles: Uint8Array;
}

export interface ParsedFireSharkRom {
  /** Parser schema marker; bump to invalidate stale IndexedDB campaign caches. */
  readonly schemaVersion: 1;
  readonly romTitle: string;
  readonly romDomesticTitle: string;
  readonly romSerial: string;
  readonly romChecksum: number;
  /** Lowercase 8-hex-digit FNV-1a of the whole ROM image. */
  readonly romHash: string;
  readonly byteLength: number;
  readonly biomeTriggers: readonly ParsedRomBiomeTrigger[];
  readonly enemyClasses: readonly ParsedRomEnemyClass[];
  readonly splines: readonly ParsedRomSpline[];
  readonly spawns: readonly ParsedRomSpawn[];
  readonly stages: readonly ParsedRomStage[];
}

const K = SEMANTIC_TILE_KIND;

interface StageBiome {
  readonly name: string;
  /** Kinds in expected dominance order: the most frequent raw tile maps onto the first kind. */
  readonly kinds: readonly SemanticTileKind[];
}

const STAGE_BIOMES: readonly StageBiome[] = [
  { name: 'Coastal Airfield', kinds: [K.WATER_DEEP, K.GRASS, K.COAST_SAND, K.WATER_SHALLOW, K.RUNWAY, K.TARMAC, K.CLIFF] },
  { name: 'Desert Canyon', kinds: [K.DESERT_SAND, K.CLIFF, K.ROAD_V, K.ROAD_H, K.TARMAC] },
  { name: 'Ocean Armada', kinds: [K.WATER_DEEP, K.STEEL_DECK, K.WATER_SHALLOW, K.COAST_SAND, K.TARMAC] },
  { name: 'Urban Highway', kinds: [K.CITY_BLOCK, K.ROAD_V, K.ROAD_H, K.GRASS, K.CLIFF] },
  { name: 'Jungle River', kinds: [K.FOREST, K.GRASS, K.WATER_DEEP, K.WATER_SHALLOW, K.BRIDGE, K.CLIFF] },
  { name: 'Armored Harbor', kinds: [K.WATER_DEEP, K.STEEL_DECK, K.WATER_SHALLOW, K.TARMAC, K.CLIFF] },
  { name: 'Arctic Base', kinds: [K.ICE_SHEET, K.CLIFF, K.WATER_DEEP, K.TARMAC, K.RUNWAY, K.WATER_SHALLOW] },
  { name: 'Volcanic Foundry', kinds: [K.FOUNDRY_FLOOR, K.CLIFF, K.STEEL_DECK, K.ROAD_V, K.ROAD_H] },
  { name: 'Battleship Fleet', kinds: [K.STEEL_DECK, K.WATER_DEEP, K.WATER_SHALLOW, K.TARMAC] },
  { name: 'Sky Fortress', kinds: [K.FORTRESS_WALL, K.STEEL_DECK, K.TARMAC, K.CLIFF] },
];

function u8(bytes: Uint8Array, offset: number): number {
  return offset < bytes.length ? bytes[offset]! : 0;
}

function u16(bytes: Uint8Array, offset: number): number {
  return (u8(bytes, offset) << 8) | u8(bytes, offset + 1);
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let text = '';
  for (let i = start; i < end; i++) {
    const code = u8(bytes, i);
    text += code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : ' ';
  }
  return text.trim();
}

/** Uppercased ASCII letters only, so `'SAME! SAME! SAME!'` matches `'SAMESAMESAME'`. */
function headerLetters(bytes: Uint8Array, start: number, end: number): string {
  let text = '';
  for (let i = start; i < end; i++) {
    const code = u8(bytes, i);
    if (code >= 0x41 && code <= 0x5a) text += String.fromCharCode(code);
    else if (code >= 0x61 && code <= 0x7a) text += String.fromCharCode(code - 0x20);
  }
  return text;
}

/** Truncating integer division (toward zero) without `Math.*`. */
function divTrunc(dividend: number, divisor: number): number {
  return (dividend / divisor) | 0;
}

/** Converts a 2-px Mega Drive screen unit into Fire Sharker playfield px (hardware-exact). */
function mdUnitToPlayfieldPx(unit: number, unitsPerScreen: number, playfieldPx: number): number {
  const signed = unit >= MD_SCREEN_UNIT_NEGATIVE ? unit - 256 : unit;
  return divTrunc(signed * playfieldPx, unitsPerScreen);
}

/** 32-bit multiply via 16-bit halves (mod 2^32), exact in doubles without `Math.imul`. */
function mul32(a: number, b: number): number {
  const lo = (a & 0xffff) * (b & 0xffff);
  const mid = ((a >>> 16) * (b & 0xffff) + (a & 0xffff) * (b >>> 16)) & 0xffff;
  return (lo + (mid << 16)) >>> 0;
}

function fnv1a32(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash = (hash ^ bytes[i]!) >>> 0;
    hash = mul32(hash, 0x01000193);
  }
  return hash >>> 0;
}

function parseBiomeTriggers(bytes: Uint8Array): ParsedRomBiomeTrigger[] {
  const triggers: ParsedRomBiomeTrigger[] = [];
  for (let offset = TRIGGER_TABLE_START; offset + TRIGGER_RECORD_BYTES <= TRIGGER_TABLE_END; offset += TRIGGER_RECORD_BYTES) {
    const scrollRow = u16(bytes, offset + 10);
    if (scrollRow === TRIGGER_SENTINEL_ROW) break;
    triggers.push({
      vdp: u16(bytes, offset),
      srcHi: u16(bytes, offset + 2),
      srcLo: u16(bytes, offset + 4),
      pal: u16(bytes, offset + 8),
      scrollRow,
    });
  }
  return triggers;
}

function parseSpawns(bytes: Uint8Array): ParsedRomSpawn[] {
  const spawns: ParsedRomSpawn[] = [];
  for (let offset = SPAWN_TABLE_START; offset + SPAWN_RECORD_BYTES <= SPAWN_TABLE_END; offset += SPAWN_RECORD_BYTES) {
    const scrollRow = u16(bytes, offset);
    const colRaw = u16(bytes, offset + 2);
    const etype = u16(bytes, offset + 4);
    const param = u16(bytes, offset + 6);
    if (scrollRow === 0 && colRaw === 0 && etype === 0 && param === 0) break;
    if (colRaw === SPAWN_SYNC_COL) continue;
    if (scrollRow >= SPAWN_MAX_SCROLL_ROW) continue;
    const isGround = param >= SPAWN_GROUND_FLAG;
    let col = colRaw >= 0x8000 ? colRaw - 65_536 : colRaw;
    if (col > SPAWN_COL_CLAMP) col = SPAWN_COL_CLAMP;
    else if (col < -SPAWN_COL_CLAMP) col = -SPAWN_COL_CLAMP;
    spawns.push({
      scrollRow,
      col,
      enemyClass: etype >> 8,
      subType: etype & 0xff,
      isGround,
      groundXRaw: isGround ? param & 0x1ff : 0,
      pathIndex: param < SPLINE_COUNT ? param : -1,
      stageIndex: divTrunc(scrollRow, STAGE_SCROLL_ROWS),
    });
  }
  return spawns;
}

function parseEnemyClasses(bytes: Uint8Array): ParsedRomEnemyClass[] {
  const classes: ParsedRomEnemyClass[] = [];
  for (let enemyClass = 0; enemyClass < ENEMY_CLASS_COUNT; enemyClass++) {
    const record = ENEMY_TABLE_START + enemyClass * ENEMY_RECORD_BYTES;
    classes.push({
      enemyClass,
      hpWord: u16(bytes, record + ENEMY_HP_OFFSET),
      flagsWord: u16(bytes, record + ENEMY_FLAGS_OFFSET),
      speedWord: u16(bytes, record + ENEMY_SPEED_OFFSET),
    });
  }
  return classes;
}

/** Distinct `MOVE_IDX` offsets, sorted ascending: each spline's command stream ends at the next one. */
function sortedSplineOffsets(bytes: Uint8Array): readonly number[] {
  const distinct: number[] = [];
  for (let index = 0; index < SPLINE_COUNT; index++) {
    const offset = u16(bytes, MOVE_INDEX_TABLE + index * 2);
    if (distinct.indexOf(offset) < 0) distinct.push(offset);
  }
  return distinct.sort((a, b) => a - b);
}

function parseSplines(bytes: Uint8Array): ParsedRomSpline[] {
  const offsets = sortedSplineOffsets(bytes);
  const splines: ParsedRomSpline[] = [];
  for (let index = 0; index < SPLINE_COUNT; index++) {
    const offset = u16(bytes, MOVE_INDEX_TABLE + index * 2);
    const base = MOVE_SEQUENCE_TABLE + offset;
    const rank = offsets.indexOf(offset);
    // Bound the command read at the next distinct spline header so unterminated splines never
    // bleed into their neighbor's records; the last one just runs into the step cap.
    const limit = rank + 1 < offsets.length ? MOVE_SEQUENCE_TABLE + offsets[rank + 1]! : base + 4 + SPLINE_MAX_STEPS * 2;
    const steps: ParsedRomSplineStep[] = [];
    for (let step = 0; step < SPLINE_MAX_STEPS; step++) {
      const cursor = base + 4 + step * 2;
      if (cursor + 1 >= limit) break;
      const b0 = u8(bytes, cursor);
      const b1 = u8(bytes, cursor + 1);
      const command = b0 >> 6;
      const angle1024 = (b0 & 0x3f) << 4;
      // An all-zero step (cmd 0, angle 0, duration 0) is the implicit terminator.
      if ((command === 0 && angle1024 === 0 && b1 === 0) || command === SPLINE_CMD_END) break;
      const pause = command === SPLINE_CMD_PAUSE;
      steps.push({
        angle1024,
        durationTicks: pause ? (b1 === 0 ? PAUSE_FALLBACK_TICKS : b1) : b1 === 0 ? 1 : b1,
        fireActive: command === SPLINE_CMD_MOVE_FIRE,
        pause,
      });
    }
    splines.push({
      index,
      x0Px: mdUnitToPlayfieldPx(u16(bytes, base) >> 8, MD_SCREEN_UNITS_X, PLAYFIELD_PX_WIDTH),
      y0Px: mdUnitToPlayfieldPx(u16(bytes, base + 2) >> 8, MD_SCREEN_UNITS_Y, PLAYFIELD_PX_HEIGHT),
      steps,
    });
  }
  return splines;
}

/**
 * Classifies one stage's metatile rows: raw tile IDs are ranked by frequency (desc, then ID asc)
 * and mapped onto the biome's kind list; the long tail falls back to the dominant kind.
 * The H-flip bit is preserved verbatim.
 *
 * Heuristic: the ROM carries no tile semantics, so this frequency-ranked mapping is an explicit
 * guess — the most frequent raw IDs in a stage are assumed to be its biome kinds in dominance order.
 */
function classifyStageTiles(bytes: Uint8Array, startRow: number, rowCount: number, kinds: readonly SemanticTileKind[]): Uint8Array {
  const size = rowCount * TILEMAP_COLS;
  const tiles = new Uint8Array(size);
  const frequency = new Uint32Array(RAW_TILE_COUNT);
  for (let i = 0; i < size; i++) {
    const raw = u8(bytes, TILEMAP_START + startRow * TILEMAP_COLS + i);
    tiles[i] = raw;
    frequency[raw & 0x7f] = frequency[raw & 0x7f]! + 1;
  }
  const ranked: number[] = [];
  for (let tile = 0; tile < RAW_TILE_COUNT; tile++) ranked.push(tile);
  ranked.sort((a, b) => frequency[b]! - frequency[a]! || a - b);
  const kindOf = new Uint8Array(RAW_TILE_COUNT);
  for (let rank = 0; rank < ranked.length; rank++) {
    const tile = ranked[rank]!;
    kindOf[tile] = frequency[tile]! > 0 && rank < kinds.length ? kinds[rank]! : kinds[0]!;
  }
  for (let i = 0; i < size; i++) tiles[i] = kindOf[tiles[i]! & 0x7f]! | (tiles[i]! & TILEMAP_FLIP_BIT);
  return tiles;
}

/**
 * Parses and validates a raw 512 KiB *Fire Shark* / *Same! Same! Same!* ROM image
 * (see `extractRomFromBytes` for `.zip` / `.smd` normalization). Throws on an unsupported image.
 */
export function parseFireSharkRom(input: Uint8Array): ParsedFireSharkRom {
  if (input.length < FIRE_SHARK_ROM_MIN_BYTES) {
    throw new Error(`Fire Shark ROM: expected at least ${FIRE_SHARK_ROM_MIN_BYTES} bytes, got ${input.length}`);
  }
  const titleBlock = headerLetters(input, HEADER_DOMESTIC_TITLE, HEADER_OVERSEAS_TITLE + HEADER_TITLE_BYTES);
  if (!titleBlock.includes('FIRESHARK') && !titleBlock.includes('SAMESAMESAME')) {
    throw new Error('Fire Shark ROM: FIRE SHARK / SAME SAME SAME title not found in header');
  }
  const stages: ParsedRomStage[] = [];
  for (let stageIndex = 0; stageIndex < STAGE_COUNT; stageIndex++) {
    const startRow = stageIndex * STAGE_METATILE_ROWS;
    const remaining = TILEMAP_ROWS - startRow;
    const rowCount = remaining < STAGE_METATILE_ROWS ? remaining : STAGE_METATILE_ROWS;
    stages.push({
      stageIndex,
      biomeName: STAGE_BIOMES[stageIndex]!.name,
      startRow,
      rowCount,
      scrollRowStart: startRow * 2,
      tiles: classifyStageTiles(input, startRow, rowCount, STAGE_BIOMES[stageIndex]!.kinds),
    });
  }
  return {
    schemaVersion: 1,
    romTitle: ascii(input, HEADER_OVERSEAS_TITLE, HEADER_OVERSEAS_TITLE + HEADER_TITLE_BYTES),
    romDomesticTitle: ascii(input, HEADER_DOMESTIC_TITLE, HEADER_DOMESTIC_TITLE + HEADER_TITLE_BYTES),
    romSerial: ascii(input, HEADER_SERIAL, HEADER_SERIAL + HEADER_SERIAL_BYTES),
    romChecksum: u16(input, HEADER_CHECKSUM),
    romHash: fnv1a32(input).toString(16).padStart(8, '0'),
    byteLength: input.length,
    biomeTriggers: parseBiomeTriggers(input),
    enemyClasses: parseEnemyClasses(input),
    splines: parseSplines(input),
    spawns: parseSpawns(input),
    stages,
  };
}
