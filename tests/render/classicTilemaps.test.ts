import { describe, expect, it } from 'vitest';
import {
  CLASSIC_LANDMARK_CORRIDORS,
  CLASSIC_STAGE_ROWS,
  CLASSIC_TILEMAPS,
  CLASSIC_TILEMAP_BIOME_IDS,
  CLASSIC_TILEMAP_COLS,
  CLASSIC_TILEMAP_ROW_HEIGHT_PX,
  classicColCenterBps,
  classicRowToScrollPx,
  classicTileAtScroll,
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

describe('Fire Sharker v0.6 Classic Campaign Overhaul — Hand-Authored 10-Stage Landmark Tilemaps (C1-Terrain)', () => {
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

      // Every tile byte encodes a valid SemanticTileKind (0..16) with optional 0x80 flip bit
      for (let i = 0; i < map.tiles.length; i++) {
        const raw = map.tiles[i]!;
        const kind = raw & 0x7f;
        expect(kind, `${sectorId} idx=${i}`).toBeGreaterThanOrEqual(0);
        expect(kind, `${sectorId} idx=${i}`).toBeLessThanOrEqual(16);
      }
    }
  });

  it('gives every stage rich multi-tile landmark variety (>= 4 distinct non-water semantic kinds) and verifies iconic stage landmarks', () => {
    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const map = CLASSIC_TILEMAPS[sectorId];
      const nonWaterKinds = new Set<SemanticTileKind>();
      let solidCells = 0;
      for (let i = 0; i < map.tiles.length; i++) {
        const kind = decodeTileKind(map.tiles[i]!);
        if (isClassicSolidLandTile(kind)) {
          solidCells++;
          nonWaterKinds.add(kind);
        }
      }
      expect(nonWaterKinds.size, `${sectorId} distinct non-water kinds: [${[...nonWaterKinds]}]`).toBeGreaterThanOrEqual(4);
      // Every stage has substantial playable landmark geography (never 85%+ featureless water!)
      expect(solidCells / map.tiles.length, `${sectorId} solid coverage`).toBeGreaterThan(0.25);
    }

    // Stage 1: ocean bay entry (r0..8), airfield runway c8..11 & tarmac c3..7/12..16 (r96..175),
    // river valley twin solid banks c1..7 & c12..18 (r184..229), fortress boss plaza (r236..255)
    expect(isClassicWaterTile(tileAt('classic_s1', 4, 10))).toBe(true);
    expect(tileAt('classic_s1', 40, 9)).toBe(5); // ROAD_V
    expect(tileAt('classic_s1', 130, 9)).toBe(10); // RUNWAY
    expect(tileAt('classic_s1', 130, 5)).toBe(9); // TARMAC
    expect(tileAt('classic_s1', 130, 14)).toBe(9); // TARMAC
    for (let r = 184; r <= 229; r++) {
      for (let c = 1; c <= 7; c++) {
        expect(isClassicSolidLandTile(tileAt('classic_s1', r, c)), `s1 west bank (${r},${c})`).toBe(true);
      }
      for (let c = 12; c <= 18; c++) {
        expect(isClassicSolidLandTile(tileAt('classic_s1', r, c)), `s1 east bank (${r},${c})`).toBe(true);
      }
    }
    expect(tileAt('classic_s1', 238, 5)).toBe(16); // FORTRESS_WALL
    expect(tileAt('classic_s1', 255, 10)).toBe(9); // Clean TARMAC boss arena

    // Stage 3: open navigable sea lane c5..14 & floating STEEL_DECK naval platform r247..271
    expect(isClassicWaterTile(tileAt('classic_s3', 40, 10))).toBe(true);
    expect(tileAt('classic_s3', 260, 10)).toBe(10); // Carrier RUNWAY
    expect(tileAt('classic_s3', 268, 10)).toBe(14); // STEEL_DECK
    expect(isClassicWaterTile(tileAt('classic_s3', 260, 2))).toBe(true); // Open water flank

    // Stage 5: meandering jungle river + wide river-delta harbor mouth r240..271
    expect(isClassicWaterTile(tileAt('classic_s5', 30, 9))).toBe(true);
    for (let c = 3; c <= 16; c++) {
      expect(isClassicWaterTile(tileAt('classic_s5', 255, c)), `s5 delta (${c})`).toBe(true);
    }

    // Stage 7: Frozen Airbase runway & tarmac r85..185, fractured ICE_SHEET glacier shelves
    expect(tileAt('classic_s7', 100, 9)).toBe(10); // RUNWAY
    expect(tileAt('classic_s7', 155, 5)).toBe(9); // TARMAC
    expect(tileAt('classic_s7', 10, 3)).toBe(13); // ICE_SHEET glacier shelf
    expect(tileAt('classic_s7', 20, 15)).toBe(13); // ICE_SHEET east shelf
    expect(tileAt('classic_s7', 20, 3)).toBe(9); // Snow-cleared radar outpost TARMAC

    // Stage 10: cloud sea entry r0..32, colossal Sky Fortress r33..265, open cloud sea finale r266..299
    for (let r = 0; r <= 32; r++) {
      for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
        expect(isClassicWaterTile(tileAt('classic_s10', r, c)), `s10 entry cloud (${r},${c})`).toBe(true);
      }
    }
    expect(tileAt('classic_s10', 60, 9)).toBe(10); // Forward Sky Flight Deck RUNWAY
    expect(tileAt('classic_s10', 130, 9)).toBe(14); // Mid-ship STEEL_DECK
    for (let r = 266; r < 300; r++) {
      for (let c = 0; c < CLASSIC_TILEMAP_COLS; c++) {
        expect(isClassicWaterTile(tileAt('classic_s10', r, c)), `s10 finale cloud (${r},${c})`).toBe(true);
      }
    }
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

      expect(bridgeComponents, `${sectorId} bridge component count`).toBeGreaterThanOrEqual(1);
    }
  });

  it('verifies every exported CLASSIC_LANDMARK_CORRIDORS entry matches the actual tilemap surface 100%', () => {
    for (const sectorId of ALL_CLASSIC_SECTORS) {
      const corridors = CLASSIC_LANDMARK_CORRIDORS[sectorId];
      expect(corridors.length, `${sectorId} corridor count`).toBeGreaterThanOrEqual(6);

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

  it('Palette Law & 5-Path CVD/HC Audit: painted L0a/L0b/L0c RGBA strips of ALL 10 stages obey S<=0.45, V<=0.48 & 0 forbidden magenta across raw + all 4 CVD/HC paths', () => {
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

  it('AuthoredTileTerrainField visual polish: lush L0c forest canopies, vertical multi-lane bridges, seamless multi-lane highways, and unified 4-col runways', () => {
    const s1Map = CLASSIC_TILEMAPS.classic_s1;
    const s1Theme = biomeForSector('classic_s1');
    const s1Field = new AuthoredTileTerrainField('classic_s1', s1Map, s1Theme);

    // 1. Lush L0c forest foliage directly painted on FOREST (4) tiles (multi-stop canopy ramp incl. canopyTop/Hi/Tip)
    const stripH = 32;
    const forestBuf = new Uint8ClampedArray(RENDER_W * stripH * 4);
    // Stage 1 row 35 col 1 is inside a dense FOREST grove
    expect(tileAt('classic_s1', 35, 1)).toBe(4);
    s1Field.paintTerraceRows({
      out: forestBuf,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 35 * 32,
      maxWorldRow2x: 35 * 32 + 31,
      theme: s1Theme,
    });
    const forestColors = new Set<number>();
    for (let y = 0; y < stripH; y++) {
      for (let x = 1 * TILE_W_2X; x < 2 * TILE_W_2X; x++) {
        const idx = (y * RENDER_W + x) * 4;
        forestColors.add((forestBuf[idx]! << 16) | (forestBuf[idx + 1]! << 8) | forestBuf[idx + 2]!);
      }
    }
    expect(forestColors.has(s1Theme.palette.canopyTop), 'L0c forest paints canopyTop').toBe(true);
    expect(forestColors.has(s1Theme.palette.canopyHi), 'L0c forest paints canopyHi').toBe(true);
    expect(forestColors.has(s1Theme.palette.canopyTip), 'L0c forest paints sunlit canopyTip').toBe(true);

    // 2. Multi-column vertical BRIDGE (Stage 1 row 59, cols 8..11) orients vertically with guardrails ONLY on outer cols 8 & 11
    const bridgeBuf = new Uint8ClampedArray(RENDER_W * stripH * 4);
    s1Field.paintTerraceRows({
      out: bridgeBuf,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 59 * 32,
      maxWorldRow2x: 59 * 32 + 31,
      theme: s1Theme,
    });
    let outerRivetPx = 0;
    let innerGuardrailPx = 0;
    for (let y = 0; y < stripH; y++) {
      // Col 8 outer west truss (localX = 3) has bridgeHi rivets
      const outIdx = (y * RENDER_W + 8 * TILE_W_2X + 3) * 4;
      const outHex = (bridgeBuf[outIdx]! << 16) | (bridgeBuf[outIdx + 1]! << 8) | bridgeBuf[outIdx + 2]!;
      if (outHex === V03_LIVING.bridgeHi) outerRivetPx++;
      // Col 9 interior roadway (localX = 4) should be clean bridge road asphalt, NOT a duplicate guardrail!
      const inIdx = (y * RENDER_W + 9 * TILE_W_2X + 4) * 4;
      const inHex = (bridgeBuf[inIdx]! << 16) | (bridgeBuf[inIdx + 1]! << 8) | bridgeBuf[inIdx + 2]!;
      if (inHex === V03_LIVING.bridgeMid) innerGuardrailPx++;
    }
    expect(outerRivetPx, 'outer west bridge guardrail rivets').toBeGreaterThanOrEqual(4);
    expect(innerGuardrailPx, 'interior bridge lane has zero duplicate guardrails').toBe(0);

    // 3. Multi-column ROAD_V (Stage 1 row 40, cols 8..11) keeps concrete curb ONLY on outer col 8 & col 11
    const roadBuf = new Uint8ClampedArray(RENDER_W * stripH * 4);
    s1Field.paintTerraceRows({
      out: roadBuf,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 40 * 32,
      maxWorldRow2x: 40 * 32 + 31,
      theme: s1Theme,
    });
    let outerCurbPx = 0;
    let innerCurbPx = 0;
    for (let y = 0; y < stripH; y++) {
      const outIdx = (y * RENDER_W + 8 * TILE_W_2X + 3) * 4;
      const outHex = (roadBuf[outIdx]! << 16) | (roadBuf[outIdx + 1]! << 8) | roadBuf[outIdx + 2]!;
      if (outHex === s1Theme.palette.cliffLight) outerCurbPx++;
      const inIdx = (y * RENDER_W + 9 * TILE_W_2X + 3) * 4;
      const inHex = (roadBuf[inIdx]! << 16) | (roadBuf[inIdx + 1]! << 8) | roadBuf[inIdx + 2]!;
      if (inHex === s1Theme.palette.cliffLight || inHex === s1Theme.palette.cliffHi) innerCurbPx++;
    }
    expect(outerCurbPx, 'outer west highway curb').toBeGreaterThan(20);
    expect(innerCurbPx, 'interior highway lane omits duplicate curb').toBe(0);

    // 4. Unified 4-col RUNWAY (Stage 1 row 130, cols 8..11) paints bold centerline along col 9|10 seam, not col 8 center
    const runwayBuf = new Uint8ClampedArray(RENDER_W * stripH * 4);
    s1Field.paintTerraceRows({
      out: runwayBuf,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 130 * 32,
      maxWorldRow2x: 130 * 32 + 31,
      theme: s1Theme,
    });
    const CONCRETE_MARK = 0x727466;
    let centerSeamMarkPx = 0;
    let outerLaneCenterMarkPx = 0;
    for (let y = 0; y < stripH; y++) {
      // Seam between col 9 (localX = 26) and col 10 (localX = 0)
      const seamIdx = (y * RENDER_W + 10 * TILE_W_2X + 0) * 4;
      const seamHex = (runwayBuf[seamIdx]! << 16) | (runwayBuf[seamIdx + 1]! << 8) | runwayBuf[seamIdx + 2]!;
      if (seamHex === CONCRETE_MARK) centerSeamMarkPx++;
      // Col 8 center (localX = 13) should NOT draw a duplicate centerline
      const col8Idx = (y * RENDER_W + 8 * TILE_W_2X + 13) * 4;
      const col8Hex = (runwayBuf[col8Idx]! << 16) | (runwayBuf[col8Idx + 1]! << 8) | runwayBuf[col8Idx + 2]!;
      if (col8Hex === CONCRETE_MARK) outerLaneCenterMarkPx++;
    }
    expect(centerSeamMarkPx, 'unified 4-col runway centerline seam').toBeGreaterThanOrEqual(14);
    expect(outerLaneCenterMarkPx, 'outer runway lane omits duplicate centerline').toBe(0);

    // 5. Deterministic rasterization parity across independent AuthoredTileTerrainField instances
    const s1FieldB = new AuthoredTileTerrainField('classic_s1', s1Map, s1Theme);
    const bridgeBufB = new Uint8ClampedArray(RENDER_W * stripH * 4);
    s1FieldB.paintTerraceRows({
      out: bridgeBufB,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 59 * 32,
      maxWorldRow2x: 59 * 32 + 31,
      theme: s1Theme,
    });
    expect(bridgeBufB).toEqual(bridgeBuf);
  });
});
