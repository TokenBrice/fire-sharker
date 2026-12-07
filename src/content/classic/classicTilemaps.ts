// Fire Sharker v0.6 — Hand-Authored 10-Stage Classic Campaign 20-Column Landmark Tilemaps (`C1-Terrain`).
//
// 100% pure deterministic integer-only TypeScript (ZERO PixiJS, ZERO DOM, ZERO `Math.*`, ZERO float literals,
// ZERO raw `/` operators — safe under `scripts/check-boundaries.mjs` and `tsconfig.sim.json`).
//
// Geometry & Coordinate Contract:
//   - Every stage tilemap is `20` columns wide (`13.5` logical px = exact `27` native 2× px per column;
//     each column `c ∈ [0..19]` spans `[c * 500, (c + 1) * 500)` bps, center = `c * 500 + 250` bps).
//   - Every metatile row is `CLASSIC_TILEMAP_ROW_HEIGHT_PX = 16` logical px tall (`32` native 2× px).
//   - `totalScrollPx = rows * 16` (256 rows = 4_096 px, 272 = 4_352 px, 288 = 4_608 px, 300 = 4_800 px).
//   - Row `0` sits at `worldY = 0` (bottom of viewport on frame 0); rows climb monotonically upward.
//   - When a `scroll_map` ground unit spawns at `(xFracBps, atScrollPx)` at the top edge (`screenY = 0`,
//     `entryOffsetFx = 0`), its invariant world Y is `worldY = atScrollPx + PLAYFIELD_H_PX` (`atScrollPx + 360`),
//     so its tile row is `clampInt(divFloor(atScrollPx + 360, 16), 0, rows - 1)` — guaranteed 1:1 with
//     `AuthoredTileTerrainField.sampleSurface(xPx, 0, atScrollPx)`!
//   - To target row `R` dead-center at top-edge entry (`screenY = 0`), use `atScrollPx = classicRowToScrollPx(R)`
//     (`maxInt(0, R * 16 + 8 - 360)`). Rows `0..22` are already on-screen at `scrollPx = 0`.
//
// Landmark Corridor Quick Reference (for Classic Stage 1–10 wave & set-piece authors):
//   Stage 1  classic_s1  COASTAL AIRFIELD   (256r / 4_096px, emerald_foothills)
//     r0..24   Open sea bay & curving sandy beach (water r0..14 center, beach r15..19, meadows r20..24)
//     r25..95  Emerald meadows, flanking pine groves, central ROAD_V c8..11 (4000..6000 bps);
//              coastal river r57..62 crossed by steel BRIDGE c8..11 (scrollPx 560..640)
//     r96..175 Airfield Complex: striped RUNWAY c8..11 (4000..6000 bps) + TARMAC aprons c3..7 & c12..16
//     r176..235 Winding river valley (water c8..11, solid twin banks c1..7 & c12..18);
//              two E-W river BRIDGES at r198..200 (scrollPx 2816..2848) & r218..220 (scrollPx 3136..3168)
//     r236..255 FORTRESS_WALL gatehouse (r237..242) + TARMAC boss staging plaza c3..16 (r244..255)
//
//   Stage 2  classic_s2  SCORCHED CANYON    (256r / 4_096px, sun_canyon)
//     r0..63   Towering canyon CLIFF walls c0..2 & c17..19, DESERT_SAND dunes, central ROAD_V c8..11
//     r64..119 Twin Oasis Gorges (r71..78 & r99..106) crossed by central ROAD_V BRIDGES c8..11
//     r120..185 Desert Forward Airbase: RUNWAY c8..11 + TARMAC aprons c3..7 & c12..16
//     r186..231 Red Rock Canyon Gauntlet + oasis spillway BRIDGE c8..11 (r207..212)
//     r232..255 Canyon Bastion FORTRESS_WALL ramparts (r234..237) + TARMAC boss arena c3..16
//
//   Stage 3  classic_s3  AZURE ARMADA       (272r / 4_352px, ocean_fleet)
//     r0..118  Wide open WATER_DEEP naval lane c5..14 (2500..7500 bps) flanked by tropical atolls c0..4 & c15..19
//     r119..145 Mid-stage Island Fortress Causeway: islands c0..6 & c13..19 + horizontal BRIDGE c7..12 (r130..133)
//     r146..244 Open sea fleet basin c5..14 flanked by atolls & breakwater piers c0..4 & c15..19
//     r245..271 Forward floating STEEL_DECK naval platform c5..14 (RUNWAY c8..11) with open water flanks c0..4 & c15..19
//
//   Stage 4  classic_s4  ARMORED HIGHWAY    (272r / 4_352px, iron_rail)
//     r0..65   Dense CITY_BLOCK districts c0..5 & c14..19 flanking 6-lane central ROAD_V c7..12 + ROAD_H avenues
//     r66..135 Industrial FOUNDRY_FLOOR yards & molten slag canals (r75..82 & r121..128) + overpass BRIDGES c7..12
//     r136..203 Downtown TARMAC military staging plaza (r138..163 c3..16) & tight urban expressway c7..12
//     r204..271 Fortress slag moat BRIDGE c7..12 (r223..230), FORTRESS_WALL ramparts (r236..249) & armored yard c3..16
//
//   Stage 5  classic_s5  JUNGLE RIVERFRONT  (272r / 4_352px, emerald_foothills)
//     r0..239  Meandering jungle river (WATER_DEEP/SHALLOW across center c6..13; navigable core c8..11)
//              bordered by thick FOREST canopies, GRASS clearings, TARMAC outposts, & 3 ROAD_H + BRIDGE crossings
//              at r49..50, r111..112, and r197..198
//     r240..271 Wide river-delta harbor mouth (WATER_DEEP c3..16, WATER_SHALLOW c2/c17) for Boss Dreadnought
//
//   Stage 6  classic_s6  IRON HARBOR        (288r / 4_608px, ocean_fleet)
//     r0..59   Harbor mouth & twin FORTRESS_WALL / STEEL_DECK breakwaters c0..5 & c14..19 (channel c6..13)
//     r60..145 Alternating giant piers: West Cargo Pier r62..94 c0..9 (water c10..19) & East Naval Pier r108..140 c10..19 (water c0..9)
//     r146..221 Twin Drydocks c0..6 & c13..19 flanking canal c7..12, crossed by gantry BRIDGES at r168..171 & r206..209
//     r222..287 Central Island Quay r222..255 c4..15 (RUNWAY c8..11) + fortified harbor boss basin (piers c0..5 & c14..19, channel c7..12)
//
//   Stage 7  classic_s7  FROZEN AIRBASE     (288r / 4_608px, arctic_citadel)
//     r0..84   Glacial fjord (water c6..13) between fractured ICE_SHEET shelves & CLIFF ridges, crossed by BRIDGES r38..41 & r70..73
//     r85..185 Snow-cleared Frozen Airbase: RUNWAY c8..11 + TARMAC aprons c3..7 & c12..16, split by fjord crevasse BRIDGE r131..138 c8..11
//     r186..253 Glacier Canyon fjord c6..13 with BRIDGE r210..213 c6..13 & arctic causeway ascent
//     r254..287 Arctic Citadel FORTRESS_WALL ramparts (r257..269) + snow-cleared TARMAC boss arena c4..15
//
//   Stage 8  classic_s8  FOUNDRY CITADEL    (288r / 4_608px, iron_rail)
//     r0..71   Central FOUNDRY_FLOOR + STEEL_DECK platform c4..15 flanked by molten slag trenches c0..3 & c16..19;
//              cross-slag trench r49..56 with twin gantry BRIDGES c4..6 & c13..15
//     r72..159 Twin Siege Yards c1..6 & c13..18 split by central slag river c7..12, linked by 3 gantry BRIDGES (r92..95, r120..123, r146..149)
//     r160..235 Crucible deck c3..16 with FORTRESS_WALL blast dividers + slag moat BRIDGE r217..224 c7..12
//     r236..287 Citadel Siege Bastion FORTRESS_WALL ramparts & riveted STEEL_DECK/FOUNDRY_FLOOR boss yard c3..16
//
//   Stage 9  classic_s9  DREADNOUGHT FLEET  (300r / 4_800px, ocean_fleet)
//     r0..94   Open sea + twin flanking Escort Super-Hulls (Port c1..6 r20..68, Starboard Carrier c13..18 r28..76, sea lane c7..12)
//     r95..187 Colossal Central Super-Carrier c4..15 r98..162 (RUNWAY c8..11, sea flanks c0..3 & c16..19) + open sea r170..187
//     r188..265 Twin Parallel Super-Dreadnoughts c1..7 & c12..18 (r190..252) linked by boarding BRIDGE c8..11 (r220..222)
//     r266..299 Forward Escort Cruiser c5..14 (r266..283) parting to open deep ocean (r284..299)
//
//   Stage 10 classic_s10 SKY FORTRESS       (300r / 4_800px, sky_armada)
//     r0..32   High-altitude cloud abyss ascent (WATER_DEEP -> 'cloud_abyss' + wispy WATER_SHALLOW banks)
//     r33..105 Sky Fortress Prow & Forward Flight Deck (RUNWAY c8..11, TARMAC/STEEL_DECK wings) + Cloud Chasm 1 twin BRIDGES c4..6 & c13..15 (r95..104)
//     r106..193 Mid-Ship Reactor Spine (STEEL_DECK/FOUNDRY_FLOOR/FORTRESS_WALL) + Cloud Chasm 2 BRIDGE c7..12 (r157..168) + Aft Citadel Deck
//     r194..265 Cloud Chasm 3 BRIDGE c7..12 (r195..202) + Final Launch Catapult RUNWAY c8..11 & tapering stern (r258..265)
//     r266..299 Parting open cloud sea (WATER_DEEP cloud abyss) for the Airborne Otakebi finale!

import { BPS_ONE, PLAYFIELD_H_PX } from '../../sim/constants';
import { absInt, clampInt, divFloor, maxInt, minInt } from '../../sim/math/fixed';
import type { ClassicSectorId, SectorId, SectorTilemapDef, SemanticTileKind } from '../types';

/* ------------------------------------------------------------------ */
/* Public geometry & stage contracts                                   */
/* ------------------------------------------------------------------ */

export const CLASSIC_TILEMAP_ROW_HEIGHT_PX = 16;
export const CLASSIC_TILEMAP_COLS = 20;

export const CLASSIC_STAGE_ROWS: Readonly<Record<ClassicSectorId, number>> = {
  classic_s1: 256,
  classic_s2: 256,
  classic_s3: 272,
  classic_s4: 272,
  classic_s5: 272,
  classic_s6: 288,
  classic_s7: 288,
  classic_s8: 288,
  classic_s9: 300,
  classic_s10: 300,
};

export type ClassicCorridorSurface = 'land' | 'water' | 'bridge' | 'airfield' | 'deck';

export interface ClassicLandmarkCorridor {
  readonly label: string;
  readonly rowStart: number;
  readonly rowEnd: number;
  readonly scrollStartPx: number;
  readonly scrollEndPx: number;
  readonly colStart: number;
  readonly colEnd: number;
  readonly xMinBps: number;
  readonly xMaxBps: number;
  readonly surface: ClassicCorridorSurface;
}

/* ------------------------------------------------------------------ */
/* Tile kind constants (mirrors `SEMANTIC_TILE_KIND` in render layer)  */
/* ------------------------------------------------------------------ */

const T_WATER_DEEP: SemanticTileKind = 0;
const T_WATER_SHALLOW: SemanticTileKind = 1;
const T_COAST_SAND: SemanticTileKind = 2;
const T_GRASS: SemanticTileKind = 3;
const T_FOREST: SemanticTileKind = 4;
const T_ROAD_V: SemanticTileKind = 5;
const T_ROAD_H: SemanticTileKind = 6;
const T_BRIDGE: SemanticTileKind = 7;
const T_CLIFF: SemanticTileKind = 8;
const T_TARMAC: SemanticTileKind = 9;
const T_RUNWAY: SemanticTileKind = 10;
const T_CITY_BLOCK: SemanticTileKind = 11;
const T_DESERT_SAND: SemanticTileKind = 12;
const T_ICE_SHEET: SemanticTileKind = 13;
const T_STEEL_DECK: SemanticTileKind = 14;
const T_FOUNDRY_FLOOR: SemanticTileKind = 15;
const T_FORTRESS_WALL: SemanticTileKind = 16;

const FLIP_H_BIT = 0x80;
const KIND_MASK = 0x7f;
const COL_WIDTH_BPS = 500;
const HALF_COL_BPS = 250;
const HALF_ROW_PX = 8;

/* ------------------------------------------------------------------ */
/* Pure deterministic integer helpers (ZERO Math.*, ZERO floats)       */
/* ------------------------------------------------------------------ */

/** Pure integer deterministic hash returning `0..255` (shift/xor/add only). */
function hashByte(a: number, b: number, seed: number): number {
  let h = ((a * 374_761_393) ^ (b * 668_265_263) ^ (seed * 144_269_504)) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = ((h + ((h << 5) >>> 0)) ^ (h >>> 7)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  return h & 0xff;
}

/** Pure integer symmetric triangle wave in `[-amp, +amp]` with period `halfPeriod * 2`. */
function triWave(row: number, halfPeriod: number, amp: number, phase: number): number {
  const full = halfPeriod * 2;
  const m = (((row + phase) % full) + full) % full;
  const tri = m <= halfPeriod ? m : full - m;
  return divFloor(tri * (amp * 2) + divFloor(halfPeriod, 2), halfPeriod) - amp;
}

/** True for tile kinds whose interior art mirrors organically under bit `0x80`. */
function canFlipTileKind(kind: SemanticTileKind): boolean {
  return (
    kind === T_COAST_SAND ||
    kind === T_GRASS ||
    kind === T_FOREST ||
    kind === T_CLIFF ||
    kind === T_TARMAC ||
    kind === T_CITY_BLOCK ||
    kind === T_DESERT_SAND ||
    kind === T_ICE_SHEET ||
    kind === T_STEEL_DECK ||
    kind === T_FOUNDRY_FLOOR
  );
}

/** Lightweight integer tilemap painter used at module init to author each 20-column stage. */
class TileCanvas {
  readonly rows: number;
  readonly tiles: Uint8Array;

  constructor(rows: number, fillTile: SemanticTileKind) {
    this.rows = rows;
    this.tiles = new Uint8Array(rows * CLASSIC_TILEMAP_COLS);
    this.tiles.fill(fillTile);
  }

  get(row: number, col: number): SemanticTileKind {
    if (row < 0 || row >= this.rows || col < 0 || col >= CLASSIC_TILEMAP_COLS) {
      return T_WATER_DEEP;
    }
    return (this.tiles[row * CLASSIC_TILEMAP_COLS + col]! & KIND_MASK) as SemanticTileKind;
  }

  set(row: number, col: number, tile: SemanticTileKind, flipH = false): void {
    if (row < 0 || row >= this.rows || col < 0 || col >= CLASSIC_TILEMAP_COLS) return;
    this.tiles[row * CLASSIC_TILEMAP_COLS + col] = flipH ? tile | FLIP_H_BIT : tile;
  }

  rowSpan(row: number, c0: number, c1: number, tile: SemanticTileKind, flipH = false): void {
    if (row < 0 || row >= this.rows) return;
    const lo = maxInt(0, c0);
    const hi = minInt(CLASSIC_TILEMAP_COLS - 1, c1);
    const byte = flipH ? tile | FLIP_H_BIT : tile;
    const rowBase = row * CLASSIC_TILEMAP_COLS;
    for (let c = lo; c <= hi; c++) {
      this.tiles[rowBase + c] = byte;
    }
  }

  rect(r0: number, r1: number, c0: number, c1: number, tile: SemanticTileKind, flipH = false): void {
    const rLo = maxInt(0, r0);
    const rHi = minInt(this.rows - 1, r1);
    for (let r = rLo; r <= rHi; r++) {
      this.rowSpan(r, c0, c1, tile, flipH);
    }
  }

  /**
   * Convert any `WATER_DEEP` cell orthogonally bordering solid non-bridge land into `WATER_SHALLOW`
   * within `[r0..r1]` so natural beaches, atolls, riverbanks, oases, and fjords get crisp shoals.
   */
  addShallowShoalRim(r0: number, r1: number): void {
    const rLo = maxInt(0, r0);
    const rHi = minInt(this.rows - 1, r1);
    const mark: number[] = [];
    for (let r = rLo; r <= rHi; r++) {
      for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
        if (this.get(r, c) !== T_WATER_DEEP) continue;
        const n = r + 1 < this.rows ? this.get(r + 1, c) : T_WATER_DEEP;
        const s = r > 0 ? this.get(r - 1, c) : T_WATER_DEEP;
        const w = c > 0 ? this.get(r, c - 1) : T_WATER_DEEP;
        const e = c + 1 < CLASSIC_TILEMAP_COLS ? this.get(r, c + 1) : T_WATER_DEEP;
        const touchesLand =
          (n >= 2 && n !== T_BRIDGE) ||
          (s >= 2 && s !== T_BRIDGE) ||
          (w >= 2 && w !== T_BRIDGE) ||
          (e >= 2 && e !== T_BRIDGE);
        if (touchesLand) mark.push(r * CLASSIC_TILEMAP_COLS + c);
      }
    }
    for (let i = 0; i < mark.length; i++) {
      this.tiles[mark[i]!] = T_WATER_SHALLOW;
    }
  }

  /**
   * Deterministically apply `0x80` H-flip variation across organic/asymmetric tiles (`CLIFF`,
   * `CITY_BLOCK`, `FOREST`, `GRASS`, `DESERT_SAND`, `ICE_SHEET`, `STEEL_DECK`, `TARMAC`, etc.)
   * while leaving `ROAD_V`, `ROAD_H`, `BRIDGE`, `RUNWAY`, `FORTRESS_WALL`, and water unflipped.
   */
  applyOrganicFlips(seed: number, mirrorEastCliffs = true): void {
    for (let r = 0; r < this.rows; r++) {
      const rowBase = r * CLASSIC_TILEMAP_COLS;
      for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
        const raw = this.tiles[rowBase + c]!;
        const kind = (raw & KIND_MASK) as SemanticTileKind;
        if (!canFlipTileKind(kind)) continue;
        if (mirrorEastCliffs && kind === T_CLIFF) {
          this.tiles[rowBase + c] = c >= 10 ? kind | FLIP_H_BIT : kind;
          continue;
        }
        if ((hashByte(r, c, seed) & 1) === 1) {
          this.tiles[rowBase + c] = kind | FLIP_H_BIT;
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Stage 1 — COASTAL AIRFIELD (`emerald_foothills`, 256 rows)          */
/* ------------------------------------------------------------------ */

function buildClassicS1(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s1;
  const g = new TileCanvas(rows, T_GRASS);

  // Act 1 (r0..24): Open sea bay with sandy beach coastline curving organically inland
  for (let r = 0; r <= 24; r++) {
    for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
      const distFromCenter = absInt(c * 2 - 19); // 1 (center c9/10) .. 19 (edges c0/19)
      // Bay curves deepest in the middle (coastline ~r14..16 center, ~r8..10 flanks)
      const wobble = (hashByte(c, 3, 11) & 1) === 0 ? 0 : 1;
      const coastRow = 16 - divFloor(distFromCenter, 3) + wobble;
      if (r < coastRow - 2) {
        g.set(r, c, T_WATER_DEEP);
      } else if (r < coastRow) {
        g.set(r, c, T_WATER_SHALLOW);
      } else if (r <= coastRow + 3) {
        g.set(r, c, T_COAST_SAND);
      } else {
        g.set(r, c, T_GRASS);
      }
    }
  }
  // Flanking coastal pine groves emerge inland behind the sandy beach headlands
  g.rect(18, 24, 0, 3, T_FOREST);
  g.rect(18, 24, 16, 19, T_FOREST);
  // Concrete coastal staging pad feeding straight into the central military highway
  g.rect(21, 24, 8, 11, T_TARMAC);

  // Act 2 (r25..95): Lush emerald meadows, flanking pine groves, central ROAD_V c8..11 & coastal river bridge
  for (let r = 25; r <= 95; r++) {
    const wForest = 3 + triWave(r, 12, 1, 2); // cols 0..2..4
    const eForest = 16 + triWave(r, 14, 1, 9); // cols 15..17..19
    g.rowSpan(r, 0, wForest, T_FOREST);
    g.rowSpan(r, eForest, 19, T_FOREST);
    g.rowSpan(r, 8, 11, T_ROAD_V);
  }
  // Roadside tarmac motor-pool turnouts & cross-country avenue
  g.rect(33, 40, 4, 7, T_TARMAC);
  g.rect(43, 44, 0, 19, T_ROAD_H);
  g.rect(43, 44, 8, 11, T_ROAD_V); // Clean intersection preserving vertical highway spine
  g.rect(72, 80, 12, 15, T_TARMAC);
  g.rect(68, 74, 4, 7, T_TARMAC);

  // Coastal river inlet (r56..63) crossed strictly by riveted steel BRIDGE on cols 8..11
  g.rect(56, 56, 0, 7, T_COAST_SAND);
  g.rect(56, 56, 12, 19, T_COAST_SAND);
  g.rect(63, 63, 0, 7, T_COAST_SAND);
  g.rect(63, 63, 12, 19, T_COAST_SAND);
  g.rect(57, 62, 0, 19, T_WATER_DEEP);
  g.rowSpan(57, 0, 7, T_WATER_SHALLOW);
  g.rowSpan(57, 12, 19, T_WATER_SHALLOW);
  g.rowSpan(62, 0, 7, T_WATER_SHALLOW);
  g.rowSpan(62, 12, 19, T_WATER_SHALLOW);
  g.rect(57, 62, 8, 11, T_BRIDGE);

  // Hilltop cliff ridges & perimeter gate wall approaching the airfield
  g.rect(82, 92, 0, 2, T_CLIFF);
  g.rect(82, 92, 17, 19, T_CLIFF);
  g.rowSpan(94, 3, 7, T_FORTRESS_WALL);
  g.rowSpan(94, 12, 16, T_FORTRESS_WALL);
  g.rect(95, 95, 3, 7, T_TARMAC);
  g.rect(95, 95, 12, 16, T_TARMAC);

  // Act 3 (r96..175): Iconic Airfield Complex — wide TARMAC aprons (c3..7, c12..16) flanking striped RUNWAY (c8..11)
  g.rect(96, 175, 0, 2, T_FOREST);
  g.rect(96, 175, 17, 19, T_FOREST);
  g.rect(96, 175, 2, 2, T_GRASS);
  g.rect(96, 175, 17, 17, T_GRASS);
  g.rect(96, 175, 3, 7, T_TARMAC);
  g.rect(96, 175, 12, 16, T_TARMAC);
  g.rect(96, 175, 8, 11, T_RUNWAY);
  // Flanking terraced cliff embankments & perimeter airfield command buildings
  g.rect(108, 132, 0, 1, T_CLIFF);
  g.rect(146, 168, 0, 1, T_CLIFF);
  g.rect(108, 132, 18, 19, T_CLIFF);
  g.rect(146, 168, 18, 19, T_CLIFF);
  g.rect(134, 144, 1, 2, T_CITY_BLOCK);
  g.rect(100, 106, 17, 18, T_CITY_BLOCK);
  // Cross-apron taxiways connecting outer maintenance yards to the runway
  g.rect(118, 119, 1, 7, T_ROAD_H);
  g.rect(118, 119, 12, 18, T_ROAD_H);
  g.rect(152, 153, 1, 7, T_ROAD_H);
  g.rect(152, 153, 12, 18, T_ROAD_H);

  // Act 4 (r176..235): Winding coastal river valley with twin solid land banks (c1..7 & c12..18) & 2 road bridges
  g.rect(176, 183, 0, 2, T_CLIFF);
  g.rect(176, 183, 17, 19, T_CLIFF);
  g.rect(176, 183, 3, 7, T_GRASS);
  g.rect(176, 183, 12, 16, T_GRASS);
  g.rect(176, 181, 8, 11, T_ROAD_V);
  g.rect(182, 183, 8, 11, T_TARMAC);

  // Winding river valley (r184..229): water stays inside c8..11 so c1..7 & c12..18 are 100% solid banks
  for (let r = 184; r <= 229; r++) {
    // Terraced cliff flanks + forest groves + grassy twin land banks
    g.rowSpan(r, 0, 1, T_CLIFF);
    g.rowSpan(r, 18, 19, T_CLIFF);
    g.rowSpan(r, 2, 3, T_FOREST);
    g.rowSpan(r, 16, 17, T_FOREST);
    g.rowSpan(r, 4, 7, T_GRASS);
    g.rowSpan(r, 12, 15, T_GRASS);

    const drift = triWave(r, 10, 1, 3); // -1, 0, +1
    const wCol = drift < 0 ? 8 : drift > 0 ? 9 : 8;
    const eCol = drift < 0 ? 10 : drift > 0 ? 11 : 11;
    // Always keep water strictly on c8..11 across bridge neighborhoods
    const isNearBridge = (r >= 196 && r <= 202) || (r >= 216 && r <= 222);
    const rw0 = isNearBridge ? 8 : wCol;
    const rw1 = isNearBridge ? 11 : eCol;
    g.rowSpan(r, rw0, rw1, T_WATER_DEEP);
    g.set(r, rw0, T_WATER_SHALLOW);
    g.set(r, rw1, T_WATER_SHALLOW);
    if (rw0 - 1 >= 7) g.set(r, rw0 - 1, T_COAST_SAND);
    if (rw1 + 1 <= 12) g.set(r, rw1 + 1, T_COAST_SAND);
  }
  // Tactical riverbank tarmac artillery pads on both solid banks
  g.rect(189, 195, 3, 6, T_TARMAC);
  g.rect(206, 214, 13, 16, T_TARMAC);
  g.rect(222, 228, 3, 6, T_TARMAC);
  // River Bridge 1 (r198..200) & River Bridge 2 (r218..220) — BRIDGE strictly over water cols 8..11
  g.rect(198, 200, 0, 7, T_ROAD_H);
  g.rect(198, 200, 12, 19, T_ROAD_H);
  g.rect(198, 200, 8, 11, T_BRIDGE);
  g.rect(218, 220, 0, 7, T_ROAD_H);
  g.rect(218, 220, 12, 19, T_ROAD_H);
  g.rect(218, 220, 8, 11, T_BRIDGE);

  // Culvert transition back onto solid fortress highway (r230..235)
  g.rect(230, 235, 0, 1, T_CLIFF);
  g.rect(230, 235, 18, 19, T_CLIFF);
  g.rect(230, 235, 2, 7, T_GRASS);
  g.rect(230, 235, 12, 17, T_GRASS);
  g.rect(230, 235, 8, 11, T_ROAD_V);

  // Act 5 (r236..255): Fortified FORTRESS_WALL bastion & wide TARMAC boss staging plaza for Iron Colossus
  g.rect(236, 255, 0, 0, T_FOREST);
  g.rect(236, 255, 19, 19, T_FOREST);
  g.rect(236, 255, 1, 2, T_CLIFF);
  g.rect(236, 255, 17, 18, T_CLIFF);
  g.rect(236, 255, 3, 16, T_TARMAC);
  // Outer fortified rampart wall & bastion gatehouse (r237..242)
  g.rect(237, 239, 2, 7, T_FORTRESS_WALL);
  g.rect(237, 239, 12, 17, T_FORTRESS_WALL);
  g.rect(240, 242, 2, 4, T_FORTRESS_WALL);
  g.rect(240, 242, 15, 17, T_FORTRESS_WALL);
  g.rect(236, 242, 8, 11, T_ROAD_V);
  // Central runway markings inside the boss staging yard, ending in clean tileable TARMAC plaza on r253..255
  g.rect(244, 251, 8, 11, T_RUNWAY);

  g.applyOrganicFlips(101);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_1_emerald_foothills',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 2 — SCORCHED CANYON (`sun_canyon`, 256 rows)                  */
/* ------------------------------------------------------------------ */

function buildClassicS2(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s2;
  const g = new TileCanvas(rows, T_DESERT_SAND);

  // Act 1 (r0..63): Arid dunes, towering canyon CLIFF walls (c0..2, c17..19) & central highway ROAD_V c8..11
  for (let r = 0; r <= 63; r++) {
    const wCliff = 2 + (triWave(r, 10, 1, 0) > 0 ? 1 : 0); // c0..2 or c0..3
    const eCliff = 17 - (triWave(r, 12, 1, 5) > 0 ? 1 : 0); // c17..19 or c16..19
    g.rowSpan(r, 0, wCliff, T_CLIFF);
    g.rowSpan(r, eCliff, 19, T_CLIFF);
    g.rowSpan(r, 8, 11, T_ROAD_V);
  }
  g.rect(22, 31, 4, 7, T_TARMAC);
  g.rect(36, 37, 3, 16, T_ROAD_H);
  g.rect(36, 37, 8, 11, T_ROAD_V);
  g.rect(45, 54, 12, 15, T_TARMAC);

  // Act 2 (r64..119): Desert Oasis Gorge with 2 water troughs crossed by canyon steel BRIDGES
  for (let r = 64; r <= 119; r++) {
    g.rowSpan(r, 0, 1, T_CLIFF);
    g.rowSpan(r, 18, 19, T_CLIFF);
    g.rowSpan(r, 8, 11, T_ROAD_V);
  }
  // Oasis palms & sandy banks framing Trough 1 (r71..78)
  g.rect(67, 70, 2, 7, T_COAST_SAND);
  g.rect(67, 70, 12, 17, T_COAST_SAND);
  g.rect(66, 69, 3, 5, T_FOREST);
  g.rect(66, 69, 14, 16, T_FOREST);
  g.rect(71, 78, 2, 17, T_WATER_DEEP);
  g.rowSpan(71, 2, 17, T_WATER_SHALLOW);
  g.rowSpan(78, 2, 17, T_WATER_SHALLOW);
  g.rect(71, 78, 8, 11, T_BRIDGE);

  // Mid-oasis desert outpost pads (r79..97)
  g.rect(79, 81, 2, 7, T_COAST_SAND);
  g.rect(79, 81, 12, 17, T_COAST_SAND);
  g.rect(83, 93, 3, 7, T_TARMAC);
  g.rect(83, 93, 12, 16, T_TARMAC);
  g.rect(85, 91, 2, 2, T_FOREST);
  g.rect(85, 91, 17, 17, T_FOREST);

  // Oasis Trough 2 (r99..106) with second canyon steel BRIDGE
  g.rect(96, 98, 2, 7, T_COAST_SAND);
  g.rect(96, 98, 12, 17, T_COAST_SAND);
  g.rect(99, 106, 2, 17, T_WATER_DEEP);
  g.rowSpan(99, 2, 17, T_WATER_SHALLOW);
  g.rowSpan(106, 2, 17, T_WATER_SHALLOW);
  g.rect(99, 106, 8, 11, T_BRIDGE);
  g.rect(107, 109, 2, 7, T_COAST_SAND);
  g.rect(107, 109, 12, 17, T_COAST_SAND);
  g.rect(108, 112, 14, 16, T_FOREST);

  // Act 3 (r120..185): Forward Desert Airbase — TARMAC aprons + striped RUNWAY c8..11
  g.rect(120, 185, 0, 1, T_CLIFF);
  g.rect(120, 185, 18, 19, T_CLIFF);
  g.rect(120, 185, 2, 2, T_DESERT_SAND);
  g.rect(120, 185, 17, 17, T_DESERT_SAND);
  g.rect(122, 183, 3, 7, T_TARMAC);
  g.rect(122, 183, 12, 16, T_TARMAC);
  g.rect(124, 181, 8, 11, T_RUNWAY);
  g.rect(120, 123, 8, 11, T_ROAD_V);
  g.rect(182, 185, 8, 11, T_ROAD_V);
  // Airbase fortification perimeter walls, cross-taxiway & bunker blocks
  g.rect(120, 121, 3, 7, T_FORTRESS_WALL);
  g.rect(120, 121, 12, 16, T_FORTRESS_WALL);
  g.rect(184, 185, 3, 7, T_FORTRESS_WALL);
  g.rect(184, 185, 12, 16, T_FORTRESS_WALL);
  g.rect(148, 149, 2, 7, T_ROAD_H);
  g.rect(148, 149, 12, 17, T_ROAD_H);
  g.rect(132, 138, 3, 4, T_CITY_BLOCK);
  g.rect(160, 166, 15, 16, T_CITY_BLOCK);

  // Act 4 (r186..231): Narrowing Red-Rock Canyon Gauntlet & Oasis Spillway Bridge
  for (let r = 186; r <= 231; r++) {
    const tight = r >= 192 && r <= 204 ? 3 : 2;
    g.rowSpan(r, 0, tight, T_CLIFF);
    g.rowSpan(r, 19 - tight, 19, T_CLIFF);
    g.rowSpan(r, 8, 11, T_ROAD_V);
  }
  // Oasis spillway (r207..212) crossed by BRIDGE c8..11
  g.rect(206, 206, 3, 7, T_COAST_SAND);
  g.rect(206, 206, 12, 16, T_COAST_SAND);
  g.rect(207, 212, 3, 16, T_WATER_DEEP);
  g.rowSpan(207, 3, 16, T_WATER_SHALLOW);
  g.rowSpan(212, 3, 16, T_WATER_SHALLOW);
  g.rect(207, 212, 8, 11, T_BRIDGE);
  g.rect(213, 213, 3, 7, T_COAST_SAND);
  g.rect(213, 213, 12, 16, T_COAST_SAND);
  // Twin canyon mesa gun decks
  g.rect(216, 226, 4, 7, T_TARMAC);
  g.rect(216, 226, 12, 15, T_TARMAC);

  // Act 5 (r232..255): Fortified Canyon Bastion (FORTRESS_WALL + TARMAC arena)
  g.rect(232, 255, 0, 1, T_CLIFF);
  g.rect(232, 255, 18, 19, T_CLIFF);
  g.rect(232, 255, 2, 2, T_DESERT_SAND);
  g.rect(232, 255, 17, 17, T_DESERT_SAND);
  g.rect(232, 255, 3, 16, T_TARMAC);
  g.rect(234, 237, 2, 7, T_FORTRESS_WALL);
  g.rect(234, 237, 12, 17, T_FORTRESS_WALL);
  g.rect(238, 240, 2, 4, T_FORTRESS_WALL);
  g.rect(238, 240, 15, 17, T_FORTRESS_WALL);
  g.rect(232, 240, 8, 11, T_ROAD_V);

  g.applyOrganicFlips(202);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_4_scorched_dune',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 3 — AZURE ARMADA (`ocean_fleet`, 272 rows)                    */
/* ------------------------------------------------------------------ */

function paintTropicalAtoll(
  g: TileCanvas,
  rStart: number,
  rEnd: number,
  side: 'west' | 'east',
  maxLandCols: number,
  padR0: number,
  padR1: number,
): void {
  const mid = divFloor(rStart + rEnd, 2);
  const halfSpan = maxInt(1, divFloor(rEnd - rStart, 2));
  for (let r = rStart; r <= rEnd; r++) {
    const d = absInt(r - mid);
    // Smooth rounded atoll silhouette: tapers cleanly toward north/south tips
    const width = maxLandCols - divFloor(d * maxLandCols, halfSpan + 2);
    if (width <= 0) continue;
    for (let k = 0; k < width; k++) {
      const c = side === 'west' ? k : CLASSIC_TILEMAP_COLS - 1 - k;
      const isBeach = k === width - 1 || d >= halfSpan - 1;
      const tile = isBeach ? T_COAST_SAND : k === 0 ? T_FOREST : T_GRASS;
      g.set(r, c, tile);
    }
    // Concrete gun pad embedded cleanly on the inland shoulder of the atoll
    if (r >= padR0 && r <= padR1 && width >= 3) {
      if (side === 'west') {
        g.rowSpan(r, 1, minInt(2, width - 2), T_TARMAC);
      } else {
        g.rowSpan(r, maxInt(CLASSIC_TILEMAP_COLS - 3, CLASSIC_TILEMAP_COLS - width + 1), CLASSIC_TILEMAP_COLS - 2, T_TARMAC);
      }
    }
  }
}

function buildClassicS3(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s3;
  const g = new TileCanvas(rows, T_WATER_DEEP);

  // Act 1 (r0..85): Open sea entry + sculpted West & East tropical atolls (c5..14 stays wide open WATER_DEEP!)
  paintTropicalAtoll(g, 16, 52, 'west', 4, 26, 42);
  paintTropicalAtoll(g, 44, 84, 'east', 4, 54, 72);

  // Act 2 (r86..165): Flanking atolls + Mid-Stage Island Fortress Causeway (r120..144)
  paintTropicalAtoll(g, 88, 114, 'west', 4, 95, 107);
  paintTropicalAtoll(g, 88, 114, 'east', 4, 95, 107);
  g.addShallowShoalRim(14, 116);

  // Mid-stage Island Fortress Causeway (r120..144): armored islands c0..6 & c13..19 connected by BRIDGE c7..12
  g.rect(120, 144, 0, 6, T_TARMAC);
  g.rect(120, 144, 13, 19, T_TARMAC);
  g.rect(120, 121, 0, 6, T_FORTRESS_WALL);
  g.rect(120, 121, 13, 19, T_FORTRESS_WALL);
  g.rect(143, 144, 0, 6, T_FORTRESS_WALL);
  g.rect(143, 144, 13, 19, T_FORTRESS_WALL);
  g.rect(123, 128, 0, 2, T_FOREST);
  g.rect(123, 128, 17, 19, T_FOREST);
  g.rect(136, 141, 1, 2, T_CITY_BLOCK);
  g.rect(136, 141, 17, 18, T_CITY_BLOCK);
  // Horizontal causeway roadway & riveted steel naval bridge strictly over deep channel cols 7..12
  g.rect(130, 133, 0, 6, T_ROAD_H);
  g.rect(130, 133, 13, 19, T_ROAD_H);
  g.rect(130, 133, 7, 12, T_BRIDGE);

  // Act 3 (r146..244): Open ocean fleet basin (c5..14 navigable) flanked by outer islets & naval breakwaters
  paintTropicalAtoll(g, 152, 192, 'west', 4, 164, 180);
  paintTropicalAtoll(g, 162, 202, 'east', 4, 174, 190);
  g.addShallowShoalRim(148, 206);
  // Flanking armored breakwater jetties funneling toward the forward Boss naval platform
  g.rect(208, 232, 0, 3, T_STEEL_DECK);
  g.rect(208, 232, 16, 19, T_STEEL_DECK);
  g.rect(212, 228, 1, 2, T_TARMAC);
  g.rect(212, 228, 17, 18, T_TARMAC);
  g.rect(208, 209, 0, 3, T_FORTRESS_WALL);
  g.rect(208, 209, 16, 19, T_FORTRESS_WALL);
  g.rect(208, 232, 4, 4, T_WATER_SHALLOW);
  g.rect(208, 232, 15, 15, T_WATER_SHALLOW);

  // Act 4 (r245..271): Massive forward floating STEEL_DECK naval staging platform (open water flanks c0..4 & c15..19!)
  g.rowSpan(245, 7, 12, T_STEEL_DECK);
  g.rowSpan(246, 6, 13, T_STEEL_DECK);
  g.rect(247, 271, 5, 14, T_STEEL_DECK);
  g.rowSpan(249, 6, 13, T_FORTRESS_WALL);
  g.rect(251, 265, 8, 11, T_RUNWAY);
  g.rect(252, 262, 6, 7, T_TARMAC);
  g.rect(252, 262, 12, 13, T_TARMAC);
  // Crisp sea-wake shoal along platform hull flanks
  g.rect(247, 271, 4, 4, T_WATER_SHALLOW);
  g.rect(247, 271, 15, 15, T_WATER_SHALLOW);
  g.rowSpan(244, 6, 13, T_WATER_SHALLOW);

  g.applyOrganicFlips(303);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_2_azure_armada',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 4 — ARMORED HIGHWAY (`iron_rail`, 272 rows)                   */
/* ------------------------------------------------------------------ */

function buildClassicS4(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s4;
  const g = new TileCanvas(rows, T_CITY_BLOCK);

  // Act 1 (r0..65): Dense tactical CITY_BLOCK urban districts flanking bold 6-lane ROAD_V expressway (c7..12)
  g.rect(0, 65, 6, 6, T_TARMAC);
  g.rect(0, 65, 13, 13, T_TARMAC);
  g.rect(0, 65, 7, 12, T_ROAD_V);
  // Urban military staging turnouts & horizontal cross-avenues
  g.rect(16, 24, 2, 6, T_TARMAC);
  g.rect(42, 50, 13, 17, T_TARMAC);
  g.rect(28, 29, 0, 19, T_ROAD_H);
  g.rect(28, 29, 7, 12, T_ROAD_V);
  g.rect(54, 55, 0, 19, T_ROAD_H);
  g.rect(54, 55, 7, 12, T_ROAD_V);

  // Act 2 (r66..135): Industrial FOUNDRY_FLOOR & molten slag canals (WATER_DEEP -> 'slag') + armored BRIDGES
  g.rect(66, 135, 0, 19, T_FOUNDRY_FLOOR);
  g.rect(66, 135, 7, 12, T_ROAD_V);
  // Flanking slag drainage gutters on foundry floor
  g.rect(84, 119, 0, 1, T_WATER_DEEP);
  g.rect(84, 119, 18, 19, T_WATER_DEEP);
  g.rect(84, 119, 2, 2, T_STEEL_DECK);
  g.rect(84, 119, 17, 17, T_STEEL_DECK);
  g.rect(92, 101, 3, 6, T_TARMAC);
  g.rect(108, 117, 13, 16, T_TARMAC);
  g.rect(104, 105, 2, 17, T_ROAD_H);
  g.rect(104, 105, 7, 12, T_ROAD_V);

  // Molten Slag Canal 1 (r75..82) & Canal 2 (r121..128) spanned cleanly by 6-lane armored overpass BRIDGES
  g.rect(75, 82, 0, 19, T_WATER_DEEP);
  g.rowSpan(75, 0, 19, T_WATER_SHALLOW);
  g.rowSpan(82, 0, 19, T_WATER_SHALLOW);
  g.rect(75, 82, 7, 12, T_BRIDGE);

  g.rect(121, 128, 0, 19, T_WATER_DEEP);
  g.rowSpan(121, 0, 19, T_WATER_SHALLOW);
  g.rowSpan(128, 0, 19, T_WATER_SHALLOW);
  g.rect(121, 128, 7, 12, T_BRIDGE);

  // Act 3 (r136..203): Wide downtown TARMAC military staging plaza + dense tactical urban expressway canyon
  g.rect(136, 165, 0, 2, T_CITY_BLOCK);
  g.rect(136, 165, 17, 19, T_CITY_BLOCK);
  g.rect(136, 165, 3, 16, T_TARMAC);
  g.rect(136, 165, 8, 11, T_ROAD_V);
  g.rect(148, 149, 0, 19, T_ROAD_H);
  g.rect(148, 149, 8, 11, T_ROAD_V);
  g.rect(162, 163, 0, 19, T_ROAD_H);
  g.rect(162, 163, 7, 12, T_ROAD_V);

  g.rect(166, 203, 0, 6, T_CITY_BLOCK);
  g.rect(166, 203, 13, 19, T_CITY_BLOCK);
  g.rect(166, 203, 7, 12, T_ROAD_V);
  g.rect(168, 175, 13, 16, T_TARMAC);
  g.rect(182, 190, 3, 6, T_TARMAC);
  g.rect(178, 179, 0, 19, T_ROAD_H);
  g.rect(178, 179, 7, 12, T_ROAD_V);
  g.rect(194, 195, 0, 19, T_ROAD_H);
  g.rect(194, 195, 7, 12, T_ROAD_V);

  // Act 4 (r204..271): Outer slag moat overpass, armored FORTRESS_WALL ramparts & boss staging yard
  g.rect(204, 222, 0, 1, T_WATER_DEEP);
  g.rect(204, 222, 18, 19, T_WATER_DEEP);
  g.rect(204, 222, 2, 6, T_FOUNDRY_FLOOR);
  g.rect(204, 222, 13, 17, T_FOUNDRY_FLOOR);
  g.rect(204, 222, 7, 12, T_ROAD_V);

  // Fortress Slag Moat (r223..230) spanned by armored overpass BRIDGE c7..12
  g.rect(223, 230, 0, 19, T_WATER_DEEP);
  g.rowSpan(223, 0, 19, T_WATER_SHALLOW);
  g.rowSpan(230, 0, 19, T_WATER_SHALLOW);
  g.rect(223, 230, 7, 12, T_BRIDGE);

  // Armored fortress ramparts & boss staging yard (r231..271)
  g.rect(231, 271, 0, 1, T_WATER_DEEP);
  g.rect(231, 271, 18, 19, T_WATER_DEEP);
  g.rect(231, 271, 2, 2, T_FOUNDRY_FLOOR);
  g.rect(231, 271, 17, 17, T_FOUNDRY_FLOOR);
  g.rect(231, 271, 3, 16, T_TARMAC);
  g.rect(236, 238, 2, 6, T_FORTRESS_WALL);
  g.rect(236, 238, 13, 17, T_FORTRESS_WALL);
  g.rect(240, 245, 4, 6, T_STEEL_DECK);
  g.rect(240, 245, 13, 15, T_STEEL_DECK);
  g.rect(247, 249, 2, 7, T_FORTRESS_WALL);
  g.rect(247, 249, 12, 17, T_FORTRESS_WALL);
  g.rect(231, 261, 8, 11, T_ROAD_V);
  g.rect(262, 271, 6, 13, T_STEEL_DECK);

  g.applyOrganicFlips(404);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_3_foundry_rail',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 5 — JUNGLE RIVERFRONT (`emerald_foothills`, 272 rows)         */
/* ------------------------------------------------------------------ */

function buildClassicS5(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s5;
  const g = new TileCanvas(rows, T_FOREST);

  // Acts 1–3 (r0..239): Sweeping meandering jungle river (center across c6..13; navigable core c8..11)
  for (let r = 0; r <= 239; r++) {
    // Hold the river dead-straight across c6..13 around each horizontal bridge crossing so bridges sit flush
    const nearCrossing =
      (r >= 47 && r <= 52) ||
      (r >= 109 && r <= 114) ||
      (r >= 195 && r <= 200);
    // Gentle integer meander shifting river center between col 8 and col 11
    const meander = r < 205 && !nearCrossing ? triWave(r, 26, 1, 6) : 0; // -1, 0, +1
    let wWater: number;
    let eWater: number;
    if (r < 205) {
      wWater = 6 + meander; // 5..7
      eWater = 13 + meander; // 12..14
    } else {
      // Gradually widen into the river-delta harbor mouth over r205..239
      const expand = divFloor((r - 205) * 4, 34); // 0..4
      wWater = maxInt(2, 6 - expand);
      eWater = minInt(17, 13 + expand);
    }

    // Lush emerald grass clearings bordering the river, backed by dense FOREST canopies
    g.rowSpan(r, 0, 19, T_FOREST);
    if (wWater >= 3) g.rowSpan(r, maxInt(1, wWater - 3), wWater - 1, T_GRASS);
    if (eWater <= 16) g.rowSpan(r, eWater + 1, minInt(18, eWater + 3), T_GRASS);
    // Mudbank / sandy riverbank lip
    if (wWater >= 1) g.set(r, wWater - 1, T_COAST_SAND);
    if (eWater <= 18) g.set(r, eWater + 1, T_COAST_SAND);

    // River water: WATER_SHALLOW flanking banks, WATER_DEEP navigable main channel
    g.rowSpan(r, wWater, eWater, T_WATER_DEEP);
    g.set(r, wWater, T_WATER_SHALLOW);
    g.set(r, eWater, T_WATER_SHALLOW);
  }

  // Sculpted jungle cliff ridges on outer flanks
  g.rect(76, 98, 0, 1, T_CLIFF);
  g.rect(118, 138, 18, 19, T_CLIFF);
  g.rect(160, 180, 0, 1, T_CLIFF);
  g.rect(160, 180, 18, 19, T_CLIFF);

  // Riverbank TARMAC military outposts & jungle clearings (strictly on solid land flanks!)
  g.rect(20, 34, 1, 4, T_TARMAC);
  g.rect(58, 72, 15, 18, T_TARMAC);
  g.rect(88, 100, 15, 18, T_TARMAC);
  g.rect(124, 136, 1, 4, T_TARMAC);
  g.rect(142, 155, 15, 18, T_TARMAC);
  // Fortified river narrows batteries (r172..184) & delta battery headlands (r222..234)
  g.rect(172, 184, 1, 4, T_TARMAC);
  g.rowSpan(172, 1, 4, T_FORTRESS_WALL);
  g.rect(172, 184, 15, 18, T_TARMAC);
  g.rowSpan(172, 15, 18, T_FORTRESS_WALL);

  // Three strategic ROAD_H + BRIDGE river crossings (BRIDGE placed strictly over actual water cells!)
  const bridgeRows: readonly [number, number][] = [
    [49, 50],
    [111, 112],
    [197, 198],
  ];
  for (let i = 0; i < bridgeRows.length; i++) {
    const [r0, r1] = bridgeRows[i]!;
    // Stabilize exact water columns across bridge rows & immediate approach rows
    for (let r = r0 - 1; r <= r1 + 1; r++) {
      // Find first and last water col on row r0
      if (r === r0 || r === r1) {
        for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
          const cur = g.get(r, c);
          if (cur === T_WATER_DEEP || cur === T_WATER_SHALLOW) {
            g.set(r, c, T_BRIDGE);
          } else {
            g.set(r, c, T_ROAD_H);
          }
        }
      }
    }
  }

  // Delta headland batteries flanking the widening river mouth (r222..234)
  g.rect(222, 232, 0, 2, T_TARMAC);
  g.rowSpan(222, 0, 2, T_FORTRESS_WALL);
  g.rect(222, 232, 17, 19, T_TARMAC);
  g.rowSpan(222, 17, 19, T_FORTRESS_WALL);

  // Act 4 (r240..271): Wide river-delta harbor mouth for Dreadnought boss (WATER_DEEP c3..16!)
  for (let r = 240; r <= 271; r++) {
    g.rowSpan(r, 0, 19, T_WATER_DEEP);
    g.set(r, 2, T_WATER_SHALLOW);
    g.set(r, 17, T_WATER_SHALLOW);
    if (r < 258) {
      g.set(r, 1, T_COAST_SAND);
      g.set(r, 18, T_COAST_SAND);
      g.set(r, 0, T_FOREST);
      g.set(r, 19, T_FOREST);
    } else {
      // Pure open delta sea bay flanking thin outer mangrove banks for clean Boss Dreadnought scrolling
      g.set(r, 0, T_COAST_SAND);
      g.set(r, 19, T_COAST_SAND);
      g.set(r, 1, T_WATER_SHALLOW);
      g.set(r, 18, T_WATER_SHALLOW);
    }
  }

  g.applyOrganicFlips(505);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_1_emerald_foothills',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 6 — IRON HARBOR (`ocean_fleet`, 288 rows)                     */
/* ------------------------------------------------------------------ */

function buildClassicS6(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s6;
  const g = new TileCanvas(rows, T_WATER_DEEP);

  // Act 1 (r0..59): Outer harbor mouth & twin armored breakwater seawalls (c0..5 & c14..19)
  g.rect(18, 42, 0, 5, T_STEEL_DECK);
  g.rect(18, 42, 14, 19, T_STEEL_DECK);
  g.rect(22, 39, 1, 4, T_TARMAC);
  g.rect(22, 39, 15, 18, T_TARMAC);
  g.rect(18, 20, 0, 5, T_FORTRESS_WALL);
  g.rect(18, 20, 14, 19, T_FORTRESS_WALL);
  // Harbor turning basin framed by outer concrete quay edges
  g.rect(43, 61, 0, 2, T_TARMAC);
  g.rect(43, 61, 17, 19, T_TARMAC);

  // Act 2 (r60..145): Massive alternating industrial piers & wide deep-water harbor channels
  // West Cargo Pier (r62..94, c0..9; water c10..19)
  g.rect(62, 94, 0, 9, T_STEEL_DECK);
  g.rect(64, 92, 2, 6, T_TARMAC);
  g.rect(64, 92, 0, 1, T_CITY_BLOCK);
  g.rect(76, 77, 0, 9, T_ROAD_H);
  g.rect(62, 94, 17, 19, T_TARMAC); // Far-east seawall quay
  g.rect(62, 94, 10, 10, T_WATER_SHALLOW);

  // Central cross-harbor turning basin (r95..107)
  g.rect(95, 107, 0, 2, T_TARMAC);
  g.rect(95, 107, 17, 19, T_TARMAC);

  // East Naval Pier (r108..140, c10..19; water c0..9)
  g.rect(108, 140, 10, 19, T_STEEL_DECK);
  g.rect(110, 138, 13, 17, T_TARMAC);
  g.rect(110, 138, 18, 19, T_CITY_BLOCK);
  g.rect(122, 123, 10, 19, T_ROAD_H);
  g.rect(108, 140, 0, 2, T_TARMAC); // Far-west seawall quay
  g.rect(108, 140, 9, 9, T_WATER_SHALLOW);

  g.rect(141, 145, 0, 2, T_TARMAC);
  g.rect(141, 145, 17, 19, T_TARMAC);

  // Act 3 (r146..221): Twin Drydock Complex (c0..6 & c13..19) flanking deep canal (c7..12) + 2 gantry BRIDGES
  g.rect(146, 215, 0, 6, T_STEEL_DECK);
  g.rect(146, 215, 13, 19, T_STEEL_DECK);
  g.rect(148, 213, 2, 5, T_TARMAC);
  g.rect(148, 213, 14, 17, T_TARMAC);
  g.rect(148, 213, 0, 1, T_CITY_BLOCK);
  g.rect(148, 213, 18, 19, T_CITY_BLOCK);
  g.rect(158, 160, 2, 6, T_FORTRESS_WALL);
  g.rect(158, 160, 13, 17, T_FORTRESS_WALL);
  g.rect(196, 198, 2, 6, T_FORTRESS_WALL);
  g.rect(196, 198, 13, 17, T_FORTRESS_WALL);
  // Canal shoal lining along drydock quays
  g.rect(146, 215, 7, 7, T_WATER_SHALLOW);
  g.rect(146, 215, 12, 12, T_WATER_SHALLOW);
  // Two Industrial Harbor Gantry Bridges strictly over canal cols 7..12
  g.rect(168, 171, 0, 6, T_ROAD_H);
  g.rect(168, 171, 13, 19, T_ROAD_H);
  g.rect(168, 171, 7, 12, T_BRIDGE);
  g.rect(206, 209, 0, 6, T_ROAD_H);
  g.rect(206, 209, 13, 19, T_ROAD_H);
  g.rect(206, 209, 7, 12, T_BRIDGE);

  // Act 4 (r222..287): Central Armored Island Quay + Inner Harbor Boss Staging Basin
  g.rect(222, 255, 4, 15, T_STEEL_DECK);
  g.rect(226, 252, 5, 14, T_TARMAC);
  g.rect(229, 251, 8, 11, T_RUNWAY);
  g.rect(222, 224, 5, 14, T_FORTRESS_WALL);
  g.rect(222, 255, 3, 3, T_WATER_SHALLOW);
  g.rect(222, 255, 16, 16, T_WATER_SHALLOW);

  // Inner harbor seawall bastion & Boss staging basin (piers c0..5 & c14..19, deep basin c7..12)
  g.rect(264, 287, 0, 5, T_STEEL_DECK);
  g.rect(264, 287, 14, 19, T_STEEL_DECK);
  g.rect(268, 287, 1, 4, T_TARMAC);
  g.rect(268, 287, 15, 18, T_TARMAC);
  g.rect(264, 266, 0, 5, T_FORTRESS_WALL);
  g.rect(264, 266, 14, 19, T_FORTRESS_WALL);
  g.rect(264, 287, 6, 6, T_WATER_SHALLOW);
  g.rect(264, 287, 13, 13, T_WATER_SHALLOW);

  g.applyOrganicFlips(606);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_2_azure_armada',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 7 — FROZEN AIRBASE (`arctic_citadel`, 288 rows)               */
/* ------------------------------------------------------------------ */

function buildClassicS7(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s7;
  const g = new TileCanvas(rows, T_ICE_SHEET);

  // Act 1 (r0..84): Fractured ICE_SHEET glacier shelves flanking an icy fjord channel + 2 fjord BRIDGES
  for (let r = 0; r <= 75; r++) {
    g.rowSpan(r, 0, 1, T_CLIFF);
    g.rowSpan(r, 18, 19, T_CLIFF);
    const drift = (r >= 36 && r <= 43) || (r >= 68 && r <= 75) ? 0 : triWave(r, 14, 1, 4);
    const wF = 6 + drift;
    const eF = 13 + drift;
    g.rowSpan(r, wF, eF, T_WATER_DEEP);
    g.set(r, wF, T_WATER_SHALLOW);
    g.set(r, eF, T_WATER_SHALLOW);
  }
  // Snow-cleared arctic radar outposts & frosted boreal pine pockets
  g.rect(18, 28, 2, 5, T_TARMAC);
  g.rect(48, 58, 14, 17, T_TARMAC);
  g.rect(30, 35, 2, 3, T_FOREST);
  g.rect(60, 66, 16, 17, T_FOREST);
  // Fjord Truss Bridge 1 (r38..41) & Bridge 2 (r70..73) — strictly over fjord cols 6..13
  g.rect(38, 41, 2, 5, T_ROAD_H);
  g.rect(38, 41, 14, 17, T_ROAD_H);
  g.rect(38, 41, 6, 13, T_BRIDGE);
  g.rect(70, 73, 2, 5, T_ROAD_H);
  g.rect(70, 73, 14, 17, T_ROAD_H);
  g.rect(70, 73, 6, 13, T_BRIDGE);

  // Ramp onto Frozen Airbase plateau (r76..84)
  g.rect(76, 84, 0, 1, T_CLIFF);
  g.rect(76, 84, 18, 19, T_CLIFF);
  g.rect(76, 84, 8, 11, T_ROAD_V);

  // Act 2 (r85..185): Frozen Airbase — snow-cleared concrete TARMAC & RUNWAY strips + glacial crevasse BRIDGE
  g.rect(85, 185, 0, 1, T_CLIFF);
  g.rect(85, 185, 18, 19, T_CLIFF);
  g.rect(85, 185, 2, 2, T_ICE_SHEET);
  g.rect(85, 185, 17, 17, T_ICE_SHEET);
  // South airbase strip (r85..129)
  g.rect(86, 129, 3, 7, T_TARMAC);
  g.rect(86, 129, 12, 16, T_TARMAC);
  g.rect(87, 128, 8, 11, T_RUNWAY);
  g.rect(106, 107, 2, 7, T_ROAD_H);
  g.rect(106, 107, 12, 17, T_ROAD_H);
  g.rect(94, 101, 3, 4, T_CITY_BLOCK);
  g.rect(114, 121, 15, 16, T_CITY_BLOCK);

  // Mid-airbase glacial fjord crevasse (r131..138) spanned by 4-col armored BRIDGE c8..11
  g.rect(130, 130, 2, 17, T_TARMAC);
  g.rect(139, 139, 2, 17, T_TARMAC);
  g.rect(130, 130, 8, 11, T_ROAD_V);
  g.rect(139, 139, 8, 11, T_ROAD_V);
  g.rect(131, 138, 2, 17, T_WATER_DEEP);
  g.rowSpan(131, 2, 17, T_WATER_SHALLOW);
  g.rowSpan(138, 2, 17, T_WATER_SHALLOW);
  g.rect(131, 138, 8, 11, T_BRIDGE);

  // North airbase main strip (r140..185)
  g.rect(140, 184, 3, 7, T_TARMAC);
  g.rect(140, 184, 12, 16, T_TARMAC);
  g.rect(141, 183, 8, 11, T_RUNWAY);
  g.rect(160, 161, 2, 7, T_ROAD_H);
  g.rect(160, 161, 12, 17, T_ROAD_H);
  g.rect(146, 153, 15, 16, T_CITY_BLOCK);
  g.rect(168, 175, 3, 4, T_CITY_BLOCK);

  // Act 3 (r186..253): Glacier Canyon fjord (c6..13) with fjord BRIDGE (r210..213) & citadel causeway ascent
  for (let r = 186; r <= 235; r++) {
    g.rowSpan(r, 0, 1, T_CLIFF);
    g.rowSpan(r, 18, 19, T_CLIFF);
    g.rowSpan(r, 6, 13, T_WATER_DEEP);
    g.set(r, 6, T_WATER_SHALLOW);
    g.set(r, 13, T_WATER_SHALLOW);
  }
  g.rect(194, 206, 2, 5, T_TARMAC);
  g.rect(218, 230, 14, 17, T_TARMAC);
  g.rect(210, 213, 2, 5, T_ROAD_H);
  g.rect(210, 213, 14, 17, T_ROAD_H);
  g.rect(210, 213, 6, 13, T_BRIDGE);

  // Citadel causeway approach (r236..253) — fjord splits to outer icy flanks c0..1 & c18..19
  g.rect(236, 253, 0, 1, T_WATER_DEEP);
  g.rect(236, 253, 18, 19, T_WATER_DEEP);
  g.rect(236, 253, 2, 3, T_ICE_SHEET);
  g.rect(236, 253, 16, 17, T_ICE_SHEET);
  g.rect(236, 253, 4, 15, T_ICE_SHEET);
  g.rect(236, 253, 8, 11, T_ROAD_V);

  // Act 4 (r254..287): Fortified Arctic FORTRESS_WALL & TARMAC citadel boss pad
  g.rect(254, 287, 0, 1, T_WATER_DEEP);
  g.rect(254, 287, 18, 19, T_WATER_DEEP);
  g.rect(254, 287, 2, 3, T_ICE_SHEET);
  g.rect(254, 287, 16, 17, T_ICE_SHEET);
  g.rect(254, 287, 4, 15, T_TARMAC);
  g.rect(257, 259, 3, 7, T_FORTRESS_WALL);
  g.rect(257, 259, 12, 16, T_FORTRESS_WALL);
  g.rect(260, 266, 8, 11, T_STEEL_DECK);
  g.rect(267, 269, 3, 7, T_FORTRESS_WALL);
  g.rect(267, 269, 12, 16, T_FORTRESS_WALL);

  g.applyOrganicFlips(707);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_5_frostbound_perimeter',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 8 — FOUNDRY CITADEL (`iron_rail`, 288 rows)                   */
/* ------------------------------------------------------------------ */

function buildClassicS8(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s8;
  const g = new TileCanvas(rows, T_FOUNDRY_FLOOR);

  // Act 1 (r0..71): Flanking molten slag trenches (c0..3, c16..19) + riveted FOUNDRY_FLOOR & STEEL_DECK hall
  g.rect(0, 71, 0, 2, T_WATER_DEEP);
  g.rect(0, 71, 17, 19, T_WATER_DEEP);
  g.rect(0, 71, 3, 3, T_WATER_SHALLOW);
  g.rect(0, 71, 16, 16, T_WATER_SHALLOW);
  g.rect(0, 71, 8, 11, T_STEEL_DECK);
  g.rect(10, 22, 4, 7, T_TARMAC);
  g.rect(32, 44, 12, 15, T_TARMAC);
  // Industrial blast dividers
  g.rect(26, 28, 4, 7, T_FORTRESS_WALL);
  g.rect(26, 28, 12, 15, T_FORTRESS_WALL);

  // Cross-slag channel 1 (r49..56) spanned by Twin Armored Gantry BRIDGES (c4..6 & c13..15)
  g.rect(49, 56, 0, 19, T_WATER_DEEP);
  g.rowSpan(49, 0, 19, T_WATER_SHALLOW);
  g.rowSpan(56, 0, 19, T_WATER_SHALLOW);
  g.rect(49, 56, 4, 6, T_BRIDGE);
  g.rect(49, 56, 13, 15, T_BRIDGE);

  // Act 2 (r72..159): Twin Siege Yards (c1..6 & c13..18) split by central molten slag river (c7..12) + 3 gantry BRIDGES
  g.rect(72, 159, 0, 0, T_WATER_DEEP);
  g.rect(72, 159, 19, 19, T_WATER_DEEP);
  g.rect(72, 159, 1, 6, T_FOUNDRY_FLOOR);
  g.rect(72, 159, 13, 18, T_FOUNDRY_FLOOR);
  g.rect(72, 159, 5, 6, T_STEEL_DECK);
  g.rect(72, 159, 13, 14, T_STEEL_DECK);
  g.rect(78, 88, 2, 4, T_TARMAC);
  g.rect(102, 114, 15, 17, T_TARMAC);
  g.rect(130, 142, 2, 4, T_TARMAC);
  g.rect(130, 142, 15, 17, T_TARMAC);
  g.rect(98, 108, 1, 2, T_CITY_BLOCK);
  g.rect(76, 86, 17, 18, T_CITY_BLOCK);
  // Central molten slag river between the twin siege yards
  g.rect(72, 159, 7, 12, T_WATER_DEEP);
  g.rect(72, 159, 7, 7, T_WATER_SHALLOW);
  g.rect(72, 159, 12, 12, T_WATER_SHALLOW);
  // Blast shields & THREE armored horizontal gantry BRIDGES connecting West & East Siege Yards
  g.rect(116, 117, 2, 6, T_FORTRESS_WALL);
  g.rect(116, 117, 13, 17, T_FORTRESS_WALL);
  const gantryRows: readonly [number, number][] = [
    [92, 95],
    [120, 123],
    [146, 149],
  ];
  for (let i = 0; i < gantryRows.length; i++) {
    const [r0, r1] = gantryRows[i]!;
    g.rect(r0, r1, 1, 6, T_ROAD_H);
    g.rect(r0, r1, 13, 18, T_ROAD_H);
    g.rect(r0, r1, 7, 12, T_BRIDGE);
  }

  // Act 3 (r160..235): Crucible Foundry Deck, blast dividers & wide slag moat BRIDGE
  g.rect(160, 235, 0, 1, T_WATER_DEEP);
  g.rect(160, 235, 18, 19, T_WATER_DEEP);
  g.rect(160, 235, 2, 2, T_WATER_SHALLOW);
  g.rect(160, 235, 17, 17, T_WATER_SHALLOW);
  g.rect(160, 235, 3, 16, T_FOUNDRY_FLOOR);
  g.rect(160, 235, 7, 12, T_STEEL_DECK);
  g.rect(164, 173, 3, 6, T_TARMAC);
  g.rect(182, 193, 13, 16, T_TARMAC);
  g.rect(202, 213, 3, 6, T_TARMAC);
  g.rect(202, 213, 13, 16, T_TARMAC);
  g.rect(176, 178, 3, 6, T_FORTRESS_WALL);
  g.rect(176, 178, 13, 16, T_FORTRESS_WALL);
  g.rect(196, 198, 4, 7, T_FORTRESS_WALL);
  g.rect(196, 198, 12, 15, T_FORTRESS_WALL);

  // Full-width Molten Slag Moat (r217..224) spanned by 6-col armored gantry BRIDGE c7..12
  g.rect(217, 224, 0, 19, T_WATER_DEEP);
  g.rowSpan(217, 0, 19, T_WATER_SHALLOW);
  g.rowSpan(224, 0, 19, T_WATER_SHALLOW);
  g.rect(217, 224, 7, 12, T_BRIDGE);

  // Act 4 (r236..287): Citadel Siege Bastion & Riveted Boss Siege Yard
  g.rect(236, 287, 0, 1, T_WATER_DEEP);
  g.rect(236, 287, 18, 19, T_WATER_DEEP);
  g.rect(236, 287, 2, 2, T_WATER_SHALLOW);
  g.rect(236, 287, 17, 17, T_WATER_SHALLOW);
  g.rect(236, 287, 3, 16, T_FOUNDRY_FLOOR);
  g.rect(236, 269, 4, 15, T_TARMAC);
  g.rect(236, 287, 6, 13, T_STEEL_DECK);
  g.rect(242, 244, 3, 7, T_FORTRESS_WALL);
  g.rect(242, 244, 12, 16, T_FORTRESS_WALL);
  g.rect(260, 262, 3, 7, T_FORTRESS_WALL);
  g.rect(260, 262, 12, 16, T_FORTRESS_WALL);

  g.applyOrganicFlips(808);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_3_foundry_rail',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 9 — DREADNOUGHT FLEET (`ocean_fleet`, 300 rows)               */
/* ------------------------------------------------------------------ */

function paintSuperHull(
  g: TileCanvas,
  rStart: number,
  rEnd: number,
  c0: number,
  c1: number,
  withWake: boolean,
): void {
  const width = c1 - c0 + 1;
  for (let r = rStart; r <= rEnd; r++) {
    let inset = 0;
    if (r - rStart === 0 && width >= 6) inset = 2;
    else if (r - rStart <= 2 && width >= 4) inset = 1;
    else if (rEnd - r === 0 && width >= 6) inset = 2;
    else if (rEnd - r <= 2 && width >= 4) inset = 1;

    const lc = c0 + inset;
    const rc = c1 - inset;
    g.rowSpan(r, lc, rc, T_STEEL_DECK);
    if (withWake) {
      if (lc > 0) g.set(r, lc - 1, T_WATER_SHALLOW);
      if (rc + 1 < CLASSIC_TILEMAP_COLS) g.set(r, rc + 1, T_WATER_SHALLOW);
    }
  }
  if (withWake) {
    // Trailing stern propeller wake foam
    for (let w = 1; w <= 4; w++) {
      g.rowSpan(rEnd + w, c0 + 1, c1 - 1, T_WATER_SHALLOW);
    }
    g.rowSpan(rStart - 1, c0 + 2, c1 - 2, T_WATER_SHALLOW);
  }
}

function buildClassicS9(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s9;
  const g = new TileCanvas(rows, T_WATER_DEEP);

  // Act 1 (r0..94): Open ocean entry + Twin Flanking Escort Super-Hulls (open center naval lane c7..12!)
  // Port Super-Battleship (c1..6, r20..68)
  paintSuperHull(g, 20, 68, 1, 6, true);
  g.rect(38, 41, 2, 3, T_FORTRESS_WALL);
  g.rect(28, 35, 2, 5, T_TARMAC);
  g.rect(52, 62, 2, 5, T_TARMAC);

  // Starboard Escort Carrier (c13..18, r28..76)
  paintSuperHull(g, 28, 76, 13, 18, true);
  g.rect(34, 70, 15, 16, T_RUNWAY);
  g.rect(46, 50, 17, 18, T_FORTRESS_WALL);

  // Act 2 (r95..187): Colossal Central Fleet Flagship Super-Carrier (c4..15, r98..162) + open ocean flanks
  paintSuperHull(g, 98, 162, 4, 15, true);
  g.rect(104, 156, 8, 11, T_RUNWAY);
  g.rect(112, 120, 5, 6, T_TARMAC);
  g.rect(142, 150, 5, 6, T_TARMAC);
  g.rect(124, 127, 13, 15, T_FORTRESS_WALL);
  g.rect(128, 136, 13, 15, T_CITY_BLOCK);
  g.rect(137, 139, 13, 15, T_FORTRESS_WALL);

  // Act 3 (r188..265): Twin Parallel Super-Dreadnought Battleline (c1..7 & c12..18) + Boarding Gantry BRIDGE
  paintSuperHull(g, 190, 252, 1, 7, true);
  paintSuperHull(g, 190, 252, 12, 18, true);
  g.rect(198, 206, 3, 6, T_TARMAC);
  g.rect(198, 206, 13, 16, T_TARMAC);
  g.rect(208, 211, 2, 5, T_FORTRESS_WALL);
  g.rect(208, 211, 14, 17, T_FORTRESS_WALL);
  g.rect(232, 235, 2, 5, T_FORTRESS_WALL);
  g.rect(232, 235, 14, 17, T_FORTRESS_WALL);
  g.rect(238, 246, 3, 6, T_TARMAC);
  g.rect(238, 246, 13, 16, T_TARMAC);
  // Central ocean channel between twin dreadnoughts stays clean WATER_DEEP (c8..11)
  g.rect(190, 252, 8, 11, T_WATER_DEEP);
  // Armored Fleet Boarding Gantry BRIDGE spanning center water cols 8..11 (r220..222)
  g.rect(220, 222, 8, 11, T_BRIDGE);

  // Act 4 (r266..299): Forward Escort Cruiser (r266..283) parting to open deep-sea finale (r284..299)
  paintSuperHull(g, 266, 283, 5, 14, true);
  g.rect(270, 279, 8, 11, T_RUNWAY);
  g.rect(268, 269, 6, 13, T_FORTRESS_WALL);

  g.applyOrganicFlips(909);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_2_azure_armada',
  };
}

/* ------------------------------------------------------------------ */
/* Stage 10 — SKY FORTRESS (`sky_armada`, 300 rows)                    */
/* ------------------------------------------------------------------ */

function buildClassicS10(): SectorTilemapDef {
  const rows = CLASSIC_STAGE_ROWS.classic_s10;
  const g = new TileCanvas(rows, T_WATER_DEEP); // 'cloud_abyss' on sky_armada!

  // Act 1 (r0..32): High-altitude parting cloud sea ascent
  g.rect(8, 15, 0, 3, T_WATER_SHALLOW);
  g.rect(16, 23, 16, 19, T_WATER_SHALLOW);
  g.rect(26, 31, 6, 13, T_WATER_SHALLOW);

  // Act 2 (r33..105): Sky Fortress Prow & Forward Flight Deck + Cloud Chasm 1 Twin Sky-Bridges
  // Stepped colossal airborne bow prow (r33..40)
  g.rect(33, 34, 8, 11, T_STEEL_DECK);
  g.rect(35, 36, 6, 13, T_STEEL_DECK);
  g.rect(37, 38, 4, 15, T_STEEL_DECK);
  g.rect(39, 94, 2, 17, T_STEEL_DECK);
  g.rect(58, 82, 1, 18, T_STEEL_DECK); // Swept forward citadel wing roots
  g.rect(39, 41, 4, 15, T_FORTRESS_WALL);
  g.rect(42, 92, 4, 7, T_TARMAC);
  g.rect(42, 92, 12, 15, T_TARMAC);
  g.rect(43, 91, 8, 11, T_RUNWAY);
  g.rect(64, 76, 2, 3, T_FOUNDRY_FLOOR);
  g.rect(64, 76, 16, 17, T_FOUNDRY_FLOOR);
  g.rect(52, 54, 3, 7, T_FORTRESS_WALL);
  g.rect(52, 54, 12, 16, T_FORTRESS_WALL);
  g.rect(84, 86, 3, 7, T_FORTRESS_WALL);
  g.rect(84, 86, 12, 16, T_FORTRESS_WALL);

  // Cloud Chasm 1 (r95..104) spanned by Twin Armored Sky-Bridges (c4..6 & c13..15)
  g.rect(95, 104, 0, 19, T_WATER_DEEP);
  g.rect(95, 104, 4, 6, T_BRIDGE);
  g.rect(95, 104, 13, 15, T_BRIDGE);

  // Act 3 (r105..193): Mid-Ship Reactor Spine + Grand Cloud Chasm 2 + Aft Citadel Command Deck
  g.rect(105, 156, 2, 17, T_STEEL_DECK);
  g.rect(107, 154, 4, 5, T_FOUNDRY_FLOOR);
  g.rect(107, 154, 14, 15, T_FOUNDRY_FLOOR);
  g.rect(107, 154, 2, 3, T_TARMAC);
  g.rect(107, 154, 16, 17, T_TARMAC);
  g.rect(112, 114, 3, 7, T_FORTRESS_WALL);
  g.rect(112, 114, 12, 16, T_FORTRESS_WALL);
  g.rect(118, 128, 3, 4, T_CITY_BLOCK);
  g.rect(134, 144, 15, 16, T_CITY_BLOCK);
  g.rect(148, 150, 3, 7, T_FORTRESS_WALL);
  g.rect(148, 150, 12, 16, T_FORTRESS_WALL);

  // Grand Cloud Chasm 2 (r157..168) spanned by 6-col Central Armored Sky-Bridge (c7..12)
  g.rect(157, 168, 0, 19, T_WATER_DEEP);
  g.rect(157, 168, 7, 12, T_BRIDGE);

  // Aft Citadel Command Deck (r169..194)
  g.rect(169, 194, 2, 17, T_STEEL_DECK);
  g.rect(171, 192, 4, 15, T_TARMAC);
  g.rect(175, 177, 3, 7, T_FORTRESS_WALL);
  g.rect(175, 177, 12, 16, T_FORTRESS_WALL);
  g.rect(179, 190, 2, 3, T_FOUNDRY_FLOOR);
  g.rect(179, 190, 16, 17, T_FOUNDRY_FLOOR);

  // Act 4 (r195..299): Cloud Chasm 3 + Final Launch Catapult Stern + Open Cloud Sea Finale (r266..299)
  // Cloud Chasm 3 (r195..202) spanned by Central Armored Sky-Bridge (c7..12)
  g.rect(195, 202, 0, 19, T_WATER_DEEP);
  g.rect(195, 202, 7, 12, T_BRIDGE);

  // Final Launch Catapult & Tapered Fortress Stern (r203..265)
  g.rect(203, 257, 2, 17, T_STEEL_DECK);
  g.rect(206, 254, 4, 7, T_TARMAC);
  g.rect(206, 254, 12, 15, T_TARMAC);
  g.rect(208, 252, 8, 11, T_RUNWAY);
  g.rect(216, 218, 3, 7, T_FORTRESS_WALL);
  g.rect(216, 218, 12, 16, T_FORTRESS_WALL);
  g.rect(246, 248, 3, 7, T_FORTRESS_WALL);
  g.rect(246, 248, 12, 16, T_FORTRESS_WALL);
  // Stern thruster nacelles & tapering hull release (r255..265)
  g.rect(258, 260, 3, 16, T_STEEL_DECK);
  g.rect(255, 259, 5, 7, T_FOUNDRY_FLOOR);
  g.rect(255, 259, 12, 14, T_FOUNDRY_FLOOR);
  g.rect(261, 263, 5, 14, T_STEEL_DECK);
  g.rect(264, 265, 7, 12, T_STEEL_DECK);

  // Open Cloud Sea Finale (r266..299) — parting wisps clearing to pure cloud abyss for Airborne Otakebi
  g.rect(266, 276, 0, 3, T_WATER_SHALLOW);
  g.rect(266, 276, 16, 19, T_WATER_SHALLOW);

  g.applyOrganicFlips(1010);
  return {
    cols: CLASSIC_TILEMAP_COLS,
    rows,
    tiles: g.tiles,
    rowHeightPx: CLASSIC_TILEMAP_ROW_HEIGHT_PX,
    biomeId: 'sec_6_sky_citadel',
  };
}

/* ------------------------------------------------------------------ */
/* Built-in 10-Stage Classic Tilemap Library                           */
/* ------------------------------------------------------------------ */

export const CLASSIC_TILEMAPS: Readonly<Record<ClassicSectorId, SectorTilemapDef>> = {
  classic_s1: buildClassicS1(),
  classic_s2: buildClassicS2(),
  classic_s3: buildClassicS3(),
  classic_s4: buildClassicS4(),
  classic_s5: buildClassicS5(),
  classic_s6: buildClassicS6(),
  classic_s7: buildClassicS7(),
  classic_s8: buildClassicS8(),
  classic_s9: buildClassicS9(),
  classic_s10: buildClassicS10(),
};

/* ------------------------------------------------------------------ */
/* Coordinate & surface query helpers for Stage Authors & Tests        */
/* ------------------------------------------------------------------ */

/**
 * Exact `atScrollPx` that brings metatile row `row`'s vertical center (`worldY = row * 16 + 8`)
 * to the top-of-screen spawn line (`screenY = 0`), clamped to `>= 0`.
 */
export function classicRowToScrollPx(row: number): number {
  return maxInt(0, row * CLASSIC_TILEMAP_ROW_HEIGHT_PX + HALF_ROW_PX - PLAYFIELD_H_PX);
}

/** Exact horizontal center in basis points (`0..10_000`) for column `col ∈ [0..19]`. */
export function classicColCenterBps(col: number): number {
  return clampInt(col, 0, CLASSIC_TILEMAP_COLS - 1) * COL_WIDTH_BPS + HALF_COL_BPS;
}

/**
 * Query the semantic tile directly underneath a ground unit spawned at `(xFracBps, atScrollPx)`
 * entering at the top of the playfield (`screenY = 0`, `worldY = atScrollPx + PLAYFIELD_H_PX = atScrollPx + 360`).
 *
 * Matches `AuthoredTileTerrainField.sampleSurface((xFracBps * 270) / 10_000, 0, atScrollPx)` 1:1!
 */
export function classicTileAtScroll(
  sectorId: ClassicSectorId,
  xFracBps: number,
  atScrollPx: number,
): SemanticTileKind {
  const tilemap = CLASSIC_TILEMAPS[sectorId];
  const worldY = atScrollPx + PLAYFIELD_H_PX;
  const rawRow = divFloor(worldY, tilemap.rowHeightPx);
  const tileRow = clampInt(rawRow, 0, tilemap.rows - 1);
  const rawCol = divFloor(xFracBps * CLASSIC_TILEMAP_COLS, BPS_ONE);
  const col = clampInt(rawCol, 0, CLASSIC_TILEMAP_COLS - 1);
  return (tilemap.tiles[tileRow * CLASSIC_TILEMAP_COLS + col]! & KIND_MASK) as SemanticTileKind;
}

/** True for open water, shallow shoals, molten slag troughs (`iron_rail`), and cloud abyss (`sky_armada`). */
export function isClassicWaterTile(kind: SemanticTileKind): boolean {
  return kind === T_WATER_DEEP || kind === T_WATER_SHALLOW;
}

/** True for any solid land / bridge / airfield / deck surface (`kind >= 2`) where ground units may stand. */
export function isClassicSolidLandTile(kind: SemanticTileKind): boolean {
  return kind >= 2;
}

/* ------------------------------------------------------------------ */
/* Exported Landmark Corridor Metadata (Stage 1–10 Authoring Guide)    */
/* ------------------------------------------------------------------ */

function corridor(
  label: string,
  rowStart: number,
  rowEnd: number,
  colStart: number,
  colEnd: number,
  surface: ClassicCorridorSurface,
): ClassicLandmarkCorridor {
  return {
    label,
    rowStart,
    rowEnd,
    scrollStartPx: classicRowToScrollPx(rowStart),
    scrollEndPx: classicRowToScrollPx(rowEnd),
    colStart,
    colEnd,
    xMinBps: colStart * COL_WIDTH_BPS,
    xMaxBps: (colEnd + 1) * COL_WIDTH_BPS,
    surface,
  };
}

export const CLASSIC_LANDMARK_CORRIDORS: Readonly<Record<ClassicSectorId, readonly ClassicLandmarkCorridor[]>> = {
  classic_s1: [
    corridor('Ocean Bay Approach', 0, 12, 4, 15, 'water'),
    corridor('Central Coastal Highway', 25, 55, 8, 11, 'land'),
    corridor('Coastal River Steel Bridge', 57, 62, 8, 11, 'bridge'),
    corridor('North Meadow Highway', 64, 93, 8, 11, 'land'),
    corridor('Airfield West Tarmac Apron', 96, 175, 3, 7, 'airfield'),
    corridor('Airfield Main Runway', 96, 175, 8, 11, 'airfield'),
    corridor('Airfield East Tarmac Apron', 96, 175, 12, 16, 'airfield'),
    corridor('River Valley West Bank', 184, 229, 1, 7, 'land'),
    corridor('River Valley East Bank', 184, 229, 12, 18, 'land'),
    corridor('River Valley Bridge South', 198, 200, 8, 11, 'bridge'),
    corridor('River Valley Bridge North', 218, 220, 8, 11, 'bridge'),
    corridor('Colossus Tarmac Staging Plaza', 244, 255, 3, 16, 'airfield'),
  ],
  classic_s2: [
    corridor('Canyon Supply Highway', 0, 69, 8, 11, 'land'),
    corridor('Oasis Bridge South', 71, 78, 8, 11, 'bridge'),
    corridor('Mid-Oasis Outpost Pads', 83, 93, 3, 16, 'airfield'),
    corridor('Oasis Bridge North', 99, 106, 8, 11, 'bridge'),
    corridor('Desert Forward Airbase Aprons & Runway', 124, 181, 3, 16, 'airfield'),
    corridor('Canyon Spillway Bridge', 207, 212, 8, 11, 'bridge'),
    corridor('Canyon Bastion Tarmac Arena', 242, 255, 3, 16, 'airfield'),
  ],
  classic_s3: [
    corridor('Open Ocean Sea Lane South', 0, 118, 5, 14, 'water'),
    corridor('West Coral Atoll Gun Pad', 26, 42, 1, 2, 'airfield'),
    corridor('East Coral Atoll Gun Pad', 54, 72, 17, 18, 'airfield'),
    corridor('Island Fortress West Deck', 122, 142, 0, 6, 'airfield'),
    corridor('Island Fortress Causeway Bridge', 130, 133, 7, 12, 'bridge'),
    corridor('Island Fortress East Deck', 122, 142, 13, 19, 'airfield'),
    corridor('Open Ocean Fleet Basin North', 146, 243, 5, 14, 'water'),
    corridor('Forward Floating Naval Staging Deck', 247, 271, 5, 14, 'deck'),
  ],
  classic_s4: [
    corridor('Urban Central Expressway South', 0, 73, 7, 12, 'land'),
    corridor('Slag Canal Overpass South', 75, 82, 7, 12, 'bridge'),
    corridor('Foundry Industrial Yards', 84, 119, 2, 17, 'deck'),
    corridor('Slag Canal Overpass Mid', 121, 128, 7, 12, 'bridge'),
    corridor('Downtown Military Staging Plaza', 138, 163, 3, 16, 'airfield'),
    corridor('Urban Expressway Canyon North', 166, 221, 7, 12, 'land'),
    corridor('Fortress Slag Moat Bridge', 223, 230, 7, 12, 'bridge'),
    corridor('Armored Fortress Staging Yard', 252, 271, 3, 16, 'deck'),
  ],
  classic_s5: [
    corridor('Navigable Jungle River Channel South', 0, 48, 8, 11, 'water'),
    corridor('West Riverbank Outpost', 20, 34, 1, 4, 'airfield'),
    corridor('Jungle River Crossing South', 49, 50, 6, 13, 'bridge'),
    corridor('Navigable Jungle River Channel Mid', 51, 110, 8, 11, 'water'),
    corridor('East Riverbank Outpost', 58, 72, 15, 18, 'airfield'),
    corridor('Jungle River Crossing Mid', 111, 112, 6, 13, 'bridge'),
    corridor('Navigable Jungle River Channel North', 113, 196, 8, 11, 'water'),
    corridor('Jungle River Crossing North', 197, 198, 6, 13, 'bridge'),
    corridor('River-Delta Harbor Boss Basin', 240, 271, 3, 16, 'water'),
  ],
  classic_s6: [
    corridor('Harbor Entrance Channel', 0, 59, 6, 13, 'water'),
    corridor('West Cargo Pier Deck', 62, 94, 0, 9, 'deck'),
    corridor('East Channel Beside West Pier', 62, 94, 11, 16, 'water'),
    corridor('West Channel Beside East Pier', 108, 140, 3, 8, 'water'),
    corridor('East Naval Pier Deck', 108, 140, 10, 19, 'deck'),
    corridor('Drydock West Apron', 146, 215, 0, 6, 'deck'),
    corridor('Drydock Central Canal', 146, 167, 8, 11, 'water'),
    corridor('Drydock Gantry Bridge South', 168, 171, 7, 12, 'bridge'),
    corridor('Drydock Gantry Bridge North', 206, 209, 7, 12, 'bridge'),
    corridor('Drydock East Apron', 146, 215, 13, 19, 'deck'),
    corridor('Central Island Quay & Runway', 226, 252, 5, 14, 'airfield'),
    corridor('Inner Harbor Boss Basin', 264, 287, 7, 12, 'water'),
  ],
  classic_s7: [
    corridor('Glacial Fjord South', 0, 37, 7, 12, 'water'),
    corridor('Fjord Truss Bridge South', 38, 41, 6, 13, 'bridge'),
    corridor('Fjord Truss Bridge North', 70, 73, 6, 13, 'bridge'),
    corridor('Frozen Airbase South Apron & Runway', 86, 129, 3, 16, 'airfield'),
    corridor('Airbase Glacial Crevasse Bridge', 131, 138, 8, 11, 'bridge'),
    corridor('Frozen Airbase North Apron & Runway', 140, 184, 3, 16, 'airfield'),
    corridor('Glacier Canyon Fjord Bridge', 210, 213, 6, 13, 'bridge'),
    corridor('Arctic Citadel Boss Tarmac Pad', 270, 287, 4, 15, 'airfield'),
  ],
  classic_s8: [
    corridor('Ironworks Entry Platform', 0, 48, 4, 15, 'deck'),
    corridor('West Slag Trench Gantry Bridge', 49, 56, 4, 6, 'bridge'),
    corridor('East Slag Trench Gantry Bridge', 49, 56, 13, 15, 'bridge'),
    corridor('Twin Siege Yard West', 72, 159, 1, 6, 'deck'),
    corridor('Twin Siege Yard East', 72, 159, 13, 18, 'deck'),
    corridor('Siege Gantry Bridge South', 92, 95, 7, 12, 'bridge'),
    corridor('Siege Gantry Bridge Mid', 120, 123, 7, 12, 'bridge'),
    corridor('Siege Gantry Bridge North', 146, 149, 7, 12, 'bridge'),
    corridor('Crucible Foundry Deck', 160, 215, 3, 16, 'deck'),
    corridor('Fortress Slag Moat Bridge', 217, 224, 7, 12, 'bridge'),
    corridor('Citadel Boss Siege Deck', 264, 287, 3, 16, 'deck'),
  ],
  classic_s9: [
    corridor('Open Ocean Armada Entry', 0, 19, 0, 19, 'water'),
    corridor('Port Escort Super-Hull', 24, 64, 2, 5, 'deck'),
    corridor('Escort Channel Open Water', 20, 76, 8, 11, 'water'),
    corridor('Starboard Escort Carrier Deck', 34, 70, 14, 17, 'deck'),
    corridor('Central Flagship Super-Carrier', 104, 156, 5, 14, 'deck'),
    corridor('Mid-Ocean Fleet Basin', 170, 187, 0, 19, 'water'),
    corridor('West Super-Dreadnought Hull', 194, 248, 2, 6, 'deck'),
    corridor('Fleet Boarding Gantry Bridge', 220, 222, 8, 11, 'bridge'),
    corridor('East Super-Dreadnought Hull', 194, 248, 13, 17, 'deck'),
    corridor('Forward Escort Cruiser Hull', 268, 280, 6, 13, 'deck'),
    corridor('Open Deep-Sea Boss Finale', 288, 299, 0, 19, 'water'),
  ],
  classic_s10: [
    corridor('Cloud Sea Ascent', 0, 32, 0, 19, 'water'),
    corridor('Forward Sky Flight Deck', 42, 92, 4, 15, 'airfield'),
    corridor('Cloud Chasm 1 West Sky-Bridge', 95, 104, 4, 6, 'bridge'),
    corridor('Cloud Chasm 1 East Sky-Bridge', 95, 104, 13, 15, 'bridge'),
    corridor('Mid-Ship Reactor Spine', 106, 155, 2, 17, 'deck'),
    corridor('Cloud Chasm 2 Central Sky-Bridge', 157, 168, 7, 12, 'bridge'),
    corridor('Aft Citadel Command Deck', 170, 193, 3, 16, 'deck'),
    corridor('Cloud Chasm 3 Catapult Sky-Bridge', 195, 202, 7, 12, 'bridge'),
    corridor('Final Launch Catapult Deck', 206, 254, 4, 15, 'airfield'),
    corridor('Open Cloud Sea Otakebi Finale', 266, 299, 0, 19, 'water'),
  ],
};

/** Stage-to-biome reference map (kept in sync with `SECTOR_BIOME_MAP` in `src/render/biomes.ts`). */
export const CLASSIC_TILEMAP_BIOME_IDS: Readonly<Record<ClassicSectorId, SectorId>> = {
  classic_s1: CLASSIC_TILEMAPS.classic_s1.biomeId,
  classic_s2: CLASSIC_TILEMAPS.classic_s2.biomeId,
  classic_s3: CLASSIC_TILEMAPS.classic_s3.biomeId,
  classic_s4: CLASSIC_TILEMAPS.classic_s4.biomeId,
  classic_s5: CLASSIC_TILEMAPS.classic_s5.biomeId,
  classic_s6: CLASSIC_TILEMAPS.classic_s6.biomeId,
  classic_s7: CLASSIC_TILEMAPS.classic_s7.biomeId,
  classic_s8: CLASSIC_TILEMAPS.classic_s8.biomeId,
  classic_s9: CLASSIC_TILEMAPS.classic_s9.biomeId,
  classic_s10: CLASSIC_TILEMAPS.classic_s10.biomeId,
};
