import { describe, expect, it } from 'vitest';
import {
  CLASSIC_LANDMARK_CORRIDORS,
  CLASSIC_S1_TAKEOFF,
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  CLASSIC_TILEMAP_BIOME_IDS,
  CLASSIC_TILEMAP_COLS,
  CLASSIC_TILEMAP_ROW_HEIGHT_PX,
  classicColCenterBps,
  classicRowToScrollPx,
  classicStageTotalScrollPx,
  classicTileAtScroll,
  classicTilemapForStage,
  isClassicSolidLandTile,
  isClassicWaterTile,
} from '@content/classic/classicTilemaps';
import { RENDER_SCALE, RENDER_W } from '@content/display';
import type { ClassicSectorId, SemanticTileKind } from '@content/types';
import { SECTOR_BIOME_MAP, biomeForSector } from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  PLAYFIELD_W,
  TERRAIN_LIMITS,
  V03_LIVING,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
} from '@render/palette';
import {
  AuthoredTileTerrainField,
  TILE_W_2X,
  decodeTileKind,
  semanticTileToSurface,
} from '@render/terrain/authoredTileField';
import { WATER_BUF_H, paintTerraceStripRgba } from '@render/terrain/terrainRibbon';
import { isNonSolidSurface } from '@render/terrain/types';

const ALL_CLASSIC_SECTORS: readonly ClassicSectorId[] = [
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
];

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

const ALL_A11Y_MATRICES = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function auditTerrainRgbaBuffer(
  rgba: Uint8ClampedArray,
  label: string,
): { checkedPixels: number; violations: string[] } {
  const violations: string[] = [];
  let checkedPixels = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a === 0) continue;
    checkedPixels += 1;

    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const hsv = rgbToHsv(r, g, b);

    if (hsv.s > TERRAIN_LIMITS.maxS + 1e-6 || hsv.v > TERRAIN_LIMITS.maxV + 1e-6) {
      if (violations.length < 10) {
        violations.push(`${label} px#${i / 4} rgb(${r},${g},${b}) S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`);
      }
    }
    if (isInForbiddenBulletBand(r, g, b)) {
      if (violations.length < 10) {
        violations.push(`${label} px#${i / 4} rgb(${r},${g},${b}) raw forbidden`);
      }
    }
    for (const [mode, mat] of ALL_A11Y_MATRICES) {
      const [mr, mg, mb] = applyColorMatrix(mat, r, g, b, 255);
      if (isInForbiddenBulletBand(mr, mg, mb)) {
        if (violations.length < 10) {
          violations.push(`${label} px#${i / 4} rgb(${r},${g},${b}) post-${mode} forbidden`);
        }
      }
    }
  }
  return { checkedPixels, violations };
}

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
      expect(CLASSIC_TILEMAP_BIOME_IDS[sectorId]).toBe(map.biomeId);
      expect(biomeForSector(map.biomeId).id, `${sectorId} biome match`).toBe(SECTOR_BIOME_MAP[sectorId]);
      // Every tile byte encodes a valid SemanticTileKind (0..24) with optional 0x80 flip bit
      for (let i = 0; i < map.tiles.length; i++) {
        const kind = map.tiles[i]! & 0x7f;
        expect(kind, `${sectorId} idx=${i}`).toBeGreaterThanOrEqual(0);
        expect(kind, `${sectorId} idx=${i}`).toBeLessThanOrEqual(24);
      }
      expect(classicTilemapForStage(sectorId)).toBe(map);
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

  it('verifies every exported CLASSIC_LANDMARK_CORRIDORS entry matches the actual tilemap surface 100%', () => {
    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const corridors = CLASSIC_LANDMARK_CORRIDORS[sectorId];
      expect(corridors.length, `${sectorId} corridor count`).toBeGreaterThanOrEqual(6);
      for (const corr of corridors) {
        expect(corr.rowEnd, `${sectorId} "${corr.label}" rows`).toBeLessThan(CLASSIC_STAGE_ROWS[sectorId]);
        expect(corr.colEnd, `${sectorId} "${corr.label}" cols`).toBeLessThan(20);
      }

      for (const corr of corridors) {
        for (let r = corr.rowStart; r <= corr.rowEnd; r++) {
          for (let c = corr.colStart; c <= corr.colEnd; c++) {
            const k = tileAt(sectorId, r, c);
            if (corr.surface === 'water') {
              expect(isClassicWaterTile(k), `${sectorId} "${corr.label}" (${r},${c}) kind=${k} expected water`).toBe(true);
            } else if (corr.surface === 'bridge') {
              expect(k, `${sectorId} "${corr.label}" (${r},${c}) expected BRIDGE (7)`).toBe(7);
            } else {
              expect(isClassicSolidLandTile(k), `${sectorId} "${corr.label}" (${r},${c}) kind=${k} expected solid land`).toBe(true);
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

  it('Palette Law & 5-Path CVD/HC Audit: painted L0a/L0b/L0c RGBA strips of ALL 10 stages obey the v0.8 terrain law S<=0.90, V<=0.90 & 0 forbidden magenta across raw + all 4 CVD/HC paths', () => {
    const stripRows = 8; // 8 metatile rows = 256 native 2× rows per band × 4 bands = 1,024 native rows per stage!
    const stripH2x = stripRows * CLASSIC_TILEMAP_ROW_HEIGHT_PX * RENDER_SCALE; // 256
    const terraceBuf = new Uint8ClampedArray(RENDER_W * stripH2x * 4);
    const deepBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const waterBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);

    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const map = CLASSIC_TILEMAPS[sectorId];
      const theme = biomeForSector(sectorId);
      const field = new AuthoredTileTerrainField(sectorId, map, theme);

      // Sample 4 representative multi-act bands per stage (entry, bridge/mid-early, landmark heart, boss staging)
      const bandStartRows = [
        0,
        Math.floor(map.rows * 0.24),
        Math.floor(map.rows * 0.52),
        map.rows - stripRows,
      ];

      let totalChecked = 0;
      for (const startRow of bandStartRows) {
        const minRow2x = startRow * CLASSIC_TILEMAP_ROW_HEIGHT_PX * RENDER_SCALE;
        const maxRow2x = minRow2x + stripH2x - 1;
        terraceBuf.fill(0);
        paintTerraceStripRgba({
          out: terraceBuf,
          width: RENDER_W,
          bufferHeight: stripH2x,
          minWorldRow2x: minRow2x,
          maxWorldRow2x: maxRow2x,
          field,
          theme,
          toroidal: false,
          premultiply: false,
        });
        const audit = auditTerrainRgbaBuffer(terraceBuf, `L0c_${sectorId}_r${startRow}`);
        totalChecked += audit.checkedPixels;
        expect(audit.violations, `L0c_${sectorId}_r${startRow} Palette Law`).toEqual([]);
      }
      expect(totalChecked, `${sectorId} total audited L0c pixels`).toBeGreaterThan(100_000);

      // Audit L0a deep backdrop & L0b water/slag/cloud-sea backdrop
      deepBuf.fill(0);
      field.paintDeepBackdrop(deepBuf, theme, false);
      const deepAudit = auditTerrainRgbaBuffer(deepBuf, `L0a_${sectorId}`);
      expect(deepAudit.checkedPixels).toBe(RENDER_W * WATER_BUF_H);
      expect(deepAudit.violations, `L0a_${sectorId} Palette Law`).toEqual([]);

      waterBuf.fill(0);
      field.paintWaterBackdrop(waterBuf, theme, false);
      const waterAudit = auditTerrainRgbaBuffer(waterBuf, `L0b_${sectorId}`);
      expect(waterAudit.checkedPixels).toBe(RENDER_W * WATER_BUF_H);
      expect(waterAudit.violations, `L0b_${sectorId} Palette Law`).toEqual([]);
    }
  });
  it('AuthoredTileTerrainField visual polish: lush forest canopies, multi-lane bridges and the unified 10-col Stage 1 runway', () => {
    const stripH = 32;
    const paint = (sectorId: ClassicSectorId, row: number): { buf: Uint8ClampedArray; hexAt: (y: number, x: number) => number } => {
      const map = CLASSIC_TILEMAPS[sectorId];
      const theme = biomeForSector(sectorId);
      const field = new AuthoredTileTerrainField(sectorId, map, theme);
      const buf = new Uint8ClampedArray(RENDER_W * stripH * 4);
      field.paintTerraceRows({
        out: buf,
        width: RENDER_W,
        bufferHeight: stripH,
        minWorldRow2x: row * 32,
        maxWorldRow2x: row * 32 + 31,
        theme,
      });
      const hexAt = (y: number, x: number): number => {
        const idx = (y * RENDER_W + x) * 4;
        return (buf[idx]! << 16) | (buf[idx + 1]! << 8) | buf[idx + 2]!;
      };
      return { buf, hexAt };
    };

    // 1. Lush L0c forest canopy on a Stage 1 scrub FOREST (4) tile
    const s1Theme = biomeForSector('classic_s1');
    expect(tileAt('classic_s1', 132, 1)).toBe(4);
    const forest = paint('classic_s1', 132);
    const forestColors = new Set<number>();
    for (let y = 0; y < stripH; y++) {
      for (let x = 1 * TILE_W_2X; x < 2 * TILE_W_2X; x++) forestColors.add(forest.hexAt(y, x));
    }
    expect(forestColors.has(s1Theme.palette.canopyTop), 'L0c forest paints canopyTop').toBe(true);

    // 2. Multi-column vertical BRIDGE across the Stage 5 moat (row 76, cols 8..11): guardrails only on outer col 8
    for (let c = 8; c <= 11; c++) expect(tileAt('classic_s5', 76, c)).toBe(7);
    const bridge = paint('classic_s5', 76);
    let outerRivetPx = 0;
    let innerGuardrailPx = 0;
    for (let y = 0; y < stripH; y++) {
      if (bridge.hexAt(y, 8 * TILE_W_2X + 3) === V03_LIVING.bridgeHi) outerRivetPx++;
      if (bridge.hexAt(y, 9 * TILE_W_2X + 4) === V03_LIVING.bridgeMid) innerGuardrailPx++;
    }
    expect(outerRivetPx, 'outer west bridge guardrail rivets').toBeGreaterThanOrEqual(4);
    expect(innerGuardrailPx, 'interior bridge lane has zero duplicate guardrails').toBe(0);

    // 3. 10-col Stage 1 RUNWAY (row 12, cols 5..14) paints dark outer concrete curb strips on cols 5 & 14 only
    const runway = paint('classic_s1', 12);
    const CONCRETE_DARK = 0x282c2e;
    let westEdgePx = 0;
    let eastEdgePx = 0;
    let interiorEdgePx = 0;
    for (let y = 0; y < stripH; y++) {
      if (runway.hexAt(y, 5 * TILE_W_2X + 1) === CONCRETE_DARK) westEdgePx++;
      if (runway.hexAt(y, 14 * TILE_W_2X + TILE_W_2X - 2) === CONCRETE_DARK) eastEdgePx++;
      if (runway.hexAt(y, 8 * TILE_W_2X + 1) === CONCRETE_DARK) interiorEdgePx++;
    }
    expect(westEdgePx, 'runway west curb strip').toBeGreaterThanOrEqual(20);
    expect(eastEdgePx, 'runway east curb strip').toBeGreaterThanOrEqual(20);
    expect(interiorEdgePx, 'interior runway lane has no outer curb strip').toBeLessThan(westEdgePx);

    // 4. Deterministic rasterization parity across independent AuthoredTileTerrainField instances
    expect(paint('classic_s5', 76).buf).toEqual(bridge.buf);
  });
});
