import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTOR_ORDER as ALL_CLASSIC_SECTORS } from '@content/campaignIds';
import { CLASSIC_SECTORS, CLASSIC_STAGE_META } from '@content/classic';
import {
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  CLASSIC_TILEMAP_COLS,
  CLASSIC_TILEMAP_ROW_HEIGHT_PX,
  classicColCenterBps,
  classicRowToScrollPx,
  classicStageTotalScrollPx,
  classicTileAtScroll,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import type { ClassicSectorId, SemanticTileKind } from '@content/types';
import { SECTOR_BIOME_MAP, biomeForSector } from '@render/biomes';
import { PLAYFIELD_W } from '@render/palette';
import {
  AuthoredTileTerrainField,
  decodeTileKind,
  semanticTileToSurface,
} from '@render/terrain/authoredTileField';
import { isNonSolidSurface } from '@render/terrain/types';

/** Stage 1 takeoff landmarks (rows/cols of `classic_s1`, inclusive). */
const CLASSIC_S1_TAKEOFF = {
  overpassRows: [0, 2],
  overpassCols: [2, 17],
  runwayCols: [5, 14],
  runwayRows: [3, 24],
  bombedGapRows: [25, 28],
  resumedRunwayRows: [29, 35],
  hangarWestCol: 0,
  hangarEastCols: [18, 19],
  hangarRows: [0, 7],
  bunkerRows: [20, 22],
} as const;

type Corridor = readonly [
  label: string, rowStart: number, rowEnd: number, colStart: number, colEnd: number,
  surface: 'land' | 'water' | 'bridge' | 'airfield' | 'deck',
];

const CLASSIC_LANDMARK_CORRIDORS: Readonly<Record<ClassicSectorId, readonly Corridor[]>> = {
  classic_s1: [
    ['Dirt Flats 1', 0, 36, 0, 4, 'land'],
    ['Dirt Flats 2', 0, 37, 15, 19, 'land'],
    ['Runway', 3, 24, 5, 14, 'airfield'],
    ['Dirt Flats 3', 38, 85, 0, 19, 'land'],
    ['Rubble Canyon 1', 86, 99, 0, 19, 'land'],
    ['Rubble Canyon 2', 112, 119, 0, 19, 'land'],
    ['Dirt Flats 4', 122, 144, 0, 19, 'land'],
    ['Dirt Flats 5', 146, 193, 0, 19, 'land'],
    ['Dirt Flats 6', 203, 250, 0, 19, 'land'],
  ],
  classic_s2: [
    ['Forest 1', 0, 7, 0, 19, 'land'],
    ['Grassland 1', 10, 23, 0, 19, 'land'],
    ['Forest 2', 30, 77, 0, 19, 'land'],
    ['Forest 3', 78, 95, 0, 19, 'land'],
    ['Open Sea 1', 100, 124, 0, 18, 'water'],
    ['Open Sea 2', 129, 162, 1, 19, 'water'],
    ['Grassland 2', 168, 184, 0, 19, 'land'],
    ['Concrete Apron 1', 198, 203, 4, 19, 'airfield'],
    ['Concrete Apron 2', 206, 249, 5, 14, 'airfield'],
  ],
  classic_s3: [
    ['Beach 1', 0, 5, 0, 19, 'land'],
    ['Open Sea 1', 11, 58, 0, 19, 'water'],
    ['Open Sea 2', 59, 106, 0, 19, 'water'],
    ['Open Sea 3', 107, 126, 0, 19, 'water'],
    ['Beach 2', 145, 156, 0, 8, 'land'],
    ['Open Sea 4', 157, 162, 0, 19, 'water'],
    ['Beach 3', 166, 176, 2, 7, 'land'],
    ['Open Sea 5', 182, 229, 0, 19, 'water'],
    ['Open Sea 6', 230, 271, 0, 19, 'water'],
  ],
  classic_s4: [
    ['Desert Dunes', 0, 47, 0, 19, 'land'],
    ['Dirt Flats 1', 48, 95, 0, 19, 'land'],
    ['Dirt Flats 2', 96, 143, 0, 19, 'land'],
    ['Dirt Flats 3', 144, 191, 0, 19, 'land'],
    ['Rail Yard 1', 192, 239, 0, 19, 'land'],
    ['Dirt Flats 4', 240, 265, 0, 19, 'land'],
    ['Rail Yard 2', 266, 271, 0, 9, 'land'],
  ],
  classic_s5: [
    ['Concrete Apron 1', 0, 7, 0, 19, 'airfield'],
    ['Concrete Apron 2', 12, 38, 0, 9, 'airfield'],
    ['Grassland', 17, 64, 11, 13, 'land'],
    ['Concrete Apron 3', 48, 74, 0, 10, 'airfield'],
    ['Open Sea', 106, 147, 0, 9, 'water'],
    ['Concrete Apron 4', 106, 144, 10, 12, 'airfield'],
    ['Concrete Apron 5', 158, 174, 0, 19, 'airfield'],
    ['Concrete Apron 6', 181, 208, 4, 14, 'airfield'],
    ['Concrete Apron 7', 209, 256, 4, 15, 'airfield'],
  ],
  classic_s6: [
    ['Desert Dunes 1', 0, 47, 0, 19, 'land'],
    ['Desert Dunes 2', 48, 95, 0, 19, 'land'],
    ['Desert Dunes 3', 96, 143, 0, 19, 'land'],
    ['Desert Dunes 4', 144, 191, 0, 19, 'land'],
    ['Desert Dunes 5', 192, 239, 0, 19, 'land'],
    ['Desert Dunes 6', 240, 287, 0, 19, 'land'],
  ],
  classic_s7: [
    ['City Blocks 1', 20, 40, 15, 19, 'land'],
    ['City Blocks 2', 28, 33, 0, 9, 'land'],
    ['Highway 1', 92, 100, 13, 19, 'land'],
    ['Highway 2', 97, 105, 4, 12, 'land'],
    ['City Blocks 3', 194, 202, 4, 12, 'land'],
    ['Open Sea 1', 215, 262, 4, 10, 'water'],
    ['Open Sea 2', 215, 262, 17, 19, 'water'],
    ['Open Sea 3', 263, 287, 4, 10, 'water'],
    ['Open Sea 4', 263, 287, 17, 19, 'water'],
  ],
  classic_s8: [
    ['Open Sea 1', 0, 7, 0, 19, 'water'],
    ['Open Sea 2', 12, 59, 0, 19, 'water'],
    ['Open Sea 3', 70, 117, 0, 19, 'water'],
    ['Open Sea 4', 118, 152, 0, 19, 'water'],
    ['Open Sea 5', 153, 167, 10, 19, 'water'],
    ['Shoal Water', 167, 195, 0, 6, 'water'],
    ['Open Sea 6', 171, 218, 7, 19, 'water'],
    ['Open Sea 7', 221, 268, 0, 19, 'water'],
    ['Open Sea 8', 269, 287, 0, 19, 'water'],
  ],
  classic_s9: [
    ['Ice Field 1', 0, 47, 0, 19, 'land'],
    ['Ice Field 2', 48, 95, 0, 19, 'land'],
    ['Ice Field 3', 96, 143, 0, 19, 'land'],
    ['Ice Field 4', 144, 191, 0, 19, 'land'],
    ['Ice Field 5', 192, 239, 0, 19, 'land'],
    ['Ice Field 6', 240, 287, 0, 19, 'land'],
    ['Ice Field 7', 288, 299, 0, 19, 'land'],
  ],
  classic_s10: [
    ['Open Sea', 0, 8, 0, 19, 'water'],
    ['Bridge', 12, 19, 8, 11, 'bridge'],
    ['Armour Deck 1', 20, 44, 3, 12, 'deck'],
    ['Armour Deck 2', 53, 100, 9, 19, 'deck'],
    ['Armour Deck 3', 102, 112, 5, 19, 'deck'],
    ['Armour Deck 4', 199, 211, 6, 14, 'deck'],
    ['Armour Deck 5', 212, 259, 3, 17, 'deck'],
    ['Armour Deck 6', 260, 285, 3, 17, 'deck'],
    ['Steel Deck', 289, 299, 0, 19, 'deck'],
  ],
};

const EXPECTED_STAGE_ROWS: Readonly<Record<ClassicSectorId, number>> = {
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

/** Stages whose moats / canals carry vertical BRIDGE spans (the rest of the original maps have none). */
const STAGES_WITH_BRIDGES: readonly ClassicSectorId[] = ['classic_s5', 'classic_s7', 'classic_s10'];

function tileAt(sectorId: ClassicSectorId, row: number, col: number): SemanticTileKind {
  const map = CLASSIC_TILEMAPS[sectorId];
  return decodeTileKind(map.tiles[row * CLASSIC_TILEMAP_COLS + col]!);
}

describe('Fire Sharker v0.6 Classic Campaign Overhaul — 1:1 Mega Drive 10-Stage Tilemaps (W1 Seat 3)', () => {
  it('defines exact 20-column × stage-row geometry, valid SemanticTileKind bytes, and biome parity for all 10 stages', () => {
    expect(CLASSIC_TILEMAP_COLS).toBe(20);
    expect(CLASSIC_TILEMAP_ROW_HEIGHT_PX).toBe(16);
    expect(CLASSIC_STAGE_ROWS).toEqual(EXPECTED_STAGE_ROWS);

    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const map = CLASSIC_TILEMAPS[sectorId];
      expect(map.cols, `${sectorId} cols`).toBe(20);
      expect(map.rowHeightPx, `${sectorId} rowHeightPx`).toBe(16);
      expect(map.rows, `${sectorId} rows`).toBe(EXPECTED_STAGE_ROWS[sectorId]);
      expect(map.tiles, `${sectorId} Uint8Array`).toBeInstanceOf(Uint8Array);
      expect(map.tiles.length, `${sectorId} tile count`).toBe(20 * EXPECTED_STAGE_ROWS[sectorId]);

      // Biome matches SECTOR_BIOME_MAP cleanly
      expect(map.biomeId).toBe(sectorId);
      expect(CLASSIC_STAGE_META.find((stage) => stage.sectorId === sectorId)?.biomeId).toBe(map.biomeId);
      expect(biomeForSector(map.biomeId).id, `${sectorId} biome match`).toBe(SECTOR_BIOME_MAP[sectorId]);
      // Every tile byte encodes a valid SemanticTileKind (0..24) with optional 0x80 flip bit
      for (let i = 0; i < map.tiles.length; i++) {
        const kind = map.tiles[i]! & 0x7f;
        expect(kind, `${sectorId} idx=${i}`).toBeGreaterThanOrEqual(0);
        expect(kind, `${sectorId} idx=${i}`).toBeLessThanOrEqual(24);
      }
      expect(CLASSIC_SECTORS[sectorId].tilemap).toBe(map);
      expect(classicStageTotalScrollPx(sectorId)).toBe(map.rows * 16);
      expect(classicStageTotalScrollPx(sectorId)).toBeGreaterThanOrEqual(4_096);
      expect(classicStageTotalScrollPx(sectorId)).toBeLessThanOrEqual(4_864);
    }
  });

  it('opens Stage 1 on the 1:1 desert airfield takeoff: blast-wall overpass, hangar towers, 10-col runway, bombed gap', () => {
    const T = CLASSIC_S1_TAKEOFF;
    for (let r = 0; r <= 2; r++) {
      for (const c of [0, 1, 18, 19]) expect(tileAt('classic_s1', r, c), `hangar (${r},${c})`).toBe(17);
      for (let c = 2; c <= 17; c++) expect(tileAt('classic_s1', r, c), `overpass (${r},${c})`).toBe(18);
    }
    expect(T.overpassCols).toEqual([2, 17]);
    expect(T.runwayCols).toEqual([5, 14]);
    for (let r = 3; r <= 24; r++) {
      for (let c = 5; c <= 14; c++) expect(tileAt('classic_s1', r, c), `runway (${r},${c})`).toBe(10);
      // Flanks: dirt shoulders dressed with hangar towers (r0..7), boulders and bunker pads (r20..22)
      for (const c of [0, 1, 2, 3, 4, 15, 16, 17, 18, 19]) {
        expect([22, 17, 19, 23], `flank (${r},${c})`).toContain(tileAt('classic_s1', r, c));
      }
      expect(tileAt('classic_s1', r, 4), `west shoulder (${r})`).toBe(22);
      expect(tileAt('classic_s1', r, 15), `east shoulder (${r})`).toBe(22);
    }
    for (let r = 0; r <= 7; r++) {
      expect(tileAt('classic_s1', r, 0), `west hangar tower r${r}`).toBe(17);
      expect(tileAt('classic_s1', r, 18), `east hangar tower r${r}`).toBe(17);
      expect(tileAt('classic_s1', r, 19), `east hangar tower r${r}`).toBe(17);
    }
    for (let r = 20; r <= 22; r++) {
      expect(tileAt('classic_s1', r, 2), `west bunker pad r${r}`).toBe(23);
      expect(tileAt('classic_s1', r, 17), `east bunker pad r${r}`).toBe(23);
    }
    for (let r = 25; r <= 28; r++) {
      for (let c = 0; c < 20; c++) expect(tileAt('classic_s1', r, c), `bombed gap (${r},${c})`).toBe(22);
    }
    for (let r = 29; r <= 35; r++) {
      for (let c = 5; c <= 14; c++) expect(tileAt('classic_s1', r, c), `resumed runway (${r},${c})`).toBe(10);
    }
    // Real Stage 1 progression afterwards: grey rubble canyon, fortress gun-port walls, bunkers, desert dirt
    const kinds = new Set<number>();
    for (let r = 36; r < 256; r++) for (let c = 0; c < 20; c++) kinds.add(tileAt('classic_s1', r, c));
    for (const k of [19, 16, 23, 22]) expect(kinds.has(k), `s1 progression has kind ${k}`).toBe(true);
    expect(tileAt('classic_s1', 255, 10), 's1 ends on desert dirt').toBe(22);
  });

  it('transcribes each stage with its authentic Mega Drive material signature', () => {
    const share = (sectorId: ClassicSectorId, kinds: readonly number[]): number => {
      const map = CLASSIC_TILEMAPS[sectorId];
      let n = 0;
      for (let i = 0; i < map.tiles.length; i++) if (kinds.includes(decodeTileKind(map.tiles[i]!))) n++;
      return n / map.tiles.length;
    };
    expect(share('classic_s1', [22, 19, 16, 23]), 's1 desert airbase / rubble / walls').toBeGreaterThan(0.75);
    expect(share('classic_s2', [3, 4]), 's2 swamp grass & forest belts').toBeGreaterThan(0.3);
    expect(share('classic_s2', [0, 1]), 's2 open ocean').toBeGreaterThan(0.15);
    expect(share('classic_s3', [0, 1]), 's3 open ocean').toBeGreaterThan(0.7);
    expect(share('classic_s4', [20]), 's4 black chasm canyon').toBeGreaterThan(0.05);
    expect(share('classic_s4', [21]), 's4 railway yards').toBeGreaterThan(0.15);
    expect(share('classic_s5', [9, 10]), 's5 olive military complex').toBeGreaterThan(0.6);
    expect(share('classic_s6', [12]), 's6 yellow desert').toBeGreaterThan(0.6);
    expect(share('classic_s6', [16]), 's6 trench walls').toBeGreaterThan(0.15);
    expect(share('classic_s7', [11, 5, 6]), 's7 city blocks & highways').toBeGreaterThan(0.3);
    expect(share('classic_s8', [0, 1]), 's8 deep ocean & reefs').toBeGreaterThan(0.85);
    expect(share('classic_s9', [13]), 's9 ice field').toBeGreaterThan(0.6);
    expect(share('classic_s9', [24]), 's9 rust pipelines').toBeGreaterThan(0.03);
    expect(share('classic_s10', [14, 15, 16]), 's10 fortress interior').toBeGreaterThan(0.7);

    // Stage-start openings: Stage 3 coast, Stage 8 open ocean
    expect(isClassicWaterTile(tileAt('classic_s8', 2, 10))).toBe(true);
    expect(isClassicWaterTile(tileAt('classic_s3', 40, 10))).toBe(true);
  });

  it('enforces the strict BRIDGE invariant across all 10 stages: every bridge component anchors solid land on opposite ends and flanks actual water (zero floating bars!)', () => {
    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const map = CLASSIC_TILEMAPS[sectorId];
      const visited = new Uint8Array(map.rows * CLASSIC_TILEMAP_COLS);
      let bridgeComponents = 0;

      for (let r = 0; r < map.rows; r++) {
        for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
          const idx = r * CLASSIC_TILEMAP_COLS + c;
          if (visited[idx] || tileAt(sectorId, r, c) !== 7) continue;

          // BFS connected component of orthogonal BRIDGE (7) cells
          bridgeComponents++;
          const queue: [number, number][] = [[r, c]];
          visited[idx] = 1;
          let touchesLandN = false;
          let touchesLandS = false;
          let touchesLandW = false;
          let touchesLandE = false;
          let touchesWaterN = false;
          let touchesWaterS = false;
          let touchesWaterW = false;
          let touchesWaterE = false;

          while (queue.length > 0) {
            const [cr, cc] = queue.pop()!;
            const neighbors: readonly [number, number, 'N' | 'S' | 'W' | 'E'][] = [
              [cr + 1, cc, 'N'],
              [cr - 1, cc, 'S'],
              [cr, cc - 1, 'W'],
              [cr, cc + 1, 'E'],
            ];
            let hasWaterOrBridgeNeighbor = false;

            for (const [nr, nc, dir] of neighbors) {
              if (nr < 0 || nr >= map.rows || nc < 0 || nc >= CLASSIC_TILEMAP_COLS) continue;
              const nk = tileAt(sectorId, nr, nc);
              if (nk === 7) {
                hasWaterOrBridgeNeighbor = true;
                const nIdx = nr * CLASSIC_TILEMAP_COLS + nc;
                if (!visited[nIdx]) {
                  visited[nIdx] = 1;
                  queue.push([nr, nc]);
                }
              } else if (isClassicWaterTile(nk)) {
                hasWaterOrBridgeNeighbor = true;
                if (dir === 'N') touchesWaterN = true;
                else if (dir === 'S') touchesWaterS = true;
                else if (dir === 'W') touchesWaterW = true;
                else touchesWaterE = true;
              } else {
                if (dir === 'N') touchesLandN = true;
                else if (dir === 'S') touchesLandS = true;
                else if (dir === 'W') touchesLandW = true;
                else touchesLandE = true;
              }
            }
            expect(hasWaterOrBridgeNeighbor, `${sectorId} bridge (${cr},${cc}) isolated on dry land`).toBe(true);
          }

          const validVerticalBridge = touchesLandN && touchesLandS && touchesWaterW && touchesWaterE;
          const validHorizontalBridge = touchesLandW && touchesLandE && touchesWaterN && touchesWaterS;
          expect(
            validVerticalBridge || validHorizontalBridge,
            `${sectorId} bridge component near (${r},${c}) must anchor solid land on both travel ends and border water on both flanks ` +
              `(land N=${touchesLandN} S=${touchesLandS} W=${touchesLandW} E=${touchesLandE}, ` +
              `water N=${touchesWaterN} S=${touchesWaterS} W=${touchesWaterW} E=${touchesWaterE})`,
          ).toBe(true);
        }
      }

      if (STAGES_WITH_BRIDGES.includes(sectorId)) {
        expect(bridgeComponents, `${sectorId} bridge component count`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('checks every landmark corridor against the authored tilemap surface', () => {
    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const corridors = CLASSIC_LANDMARK_CORRIDORS[sectorId];
      expect(corridors.length, `${sectorId} corridor count`).toBeGreaterThanOrEqual(6);
      for (const [label, rowStart, rowEnd, colStart, colEnd, surface] of corridors) {
        expect(rowEnd, `${sectorId} "${label}" rows`).toBeLessThan(CLASSIC_STAGE_ROWS[sectorId]);
        expect(colEnd, `${sectorId} "${label}" cols`).toBeLessThan(20);
        for (let r = rowStart; r <= rowEnd; r++) {
          for (let c = colStart; c <= colEnd; c++) {
            const k = tileAt(sectorId, r, c);
            if (surface === 'water') {
              expect(isClassicWaterTile(k), `${sectorId} "${label}" (${r},${c}) kind=${k} expected water`).toBe(true);
            } else if (surface === 'bridge') {
              expect(k, `${sectorId} "${label}" (${r},${c}) expected BRIDGE (7)`).toBe(7);
            } else {
              expect(isClassicSolidLandTile(k), `${sectorId} "${label}" (${r},${c}) kind=${k} expected solid land`).toBe(true);
            }
          }
        }
      }
    }
  });

  it('agrees 1:1 between classicTileAtScroll() and AuthoredTileTerrainField.sampleSurface() across all 10 stages', () => {
    const sampleBpsValues = [0, 250, 500, 1250, 2500, 3750, 4750, 5000, 6250, 7500, 8750, 9500, 9999, 10_000];

    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const map = CLASSIC_TILEMAPS[sectorId];
      const theme = biomeForSector(sectorId);
      const field = new AuthoredTileTerrainField(sectorId, map, theme);
      const totalScrollPx = map.rows * CLASSIC_TILEMAP_ROW_HEIGHT_PX;

      // Test scroll offsets from negative clamping through every row to past-end clamping
      const scrollSamples: number[] = [-128, 0, 16, 120, totalScrollPx - 1, totalScrollPx + 400];
      for (let r = 22; r < map.rows; r += 7) {
        scrollSamples.push(classicRowToScrollPx(r));
      }

      for (const atScrollPx of scrollSamples) {
        for (const xFracBps of sampleBpsValues) {
          const kind = classicTileAtScroll(sectorId, xFracBps, atScrollPx);
          const xPx = (xFracBps * PLAYFIELD_W) / 10_000;
          const fieldSurface = field.sampleSurface(xPx, 0, atScrollPx);
          const expectedSurface = semanticTileToSurface(kind, field.waterSurface);

          expect(fieldSurface, `${sectorId} scroll=${atScrollPx} bps=${xFracBps}`).toBe(expectedSurface);
          expect(isClassicWaterTile(kind), `${sectorId} water/nonSolid parity`).toBe(isNonSolidSurface(fieldSurface));
          expect(isClassicSolidLandTile(kind), `${sectorId} solid/water partition`).toBe(!isClassicWaterTile(kind));
        }
      }

      // Verify classicRowToScrollPx + classicColCenterBps hit the exact authored tile for every row >= 22
      for (let r = 22; r < map.rows; r += 5) {
        const atScrollPx = classicRowToScrollPx(r);
        for (let c = 0; c < CLASSIC_TILEMAP_COLS; c += 3) {
          expect(classicTileAtScroll(sectorId, classicColCenterBps(c), atScrollPx), `${sectorId} (${r},${c})`).toBe(
            tileAt(sectorId, r, c),
          );
        }
      }
    }
  });
});
