import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { RENDER_H, RENDER_SCALE, RENDER_W } from '@content/display';
import type { ResolvedPilotLoadout, SectorId, SectorTilemapDef, SemanticTileKind } from '@content/types';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import { biomeForSector } from '@render/biomes';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  PLAYFIELD_H,
  PLAYFIELD_W,
  TERRAIN_LIMITS,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
} from '@render/palette';
import {
  AuthoredTileTerrainField,
  TILEMAP_COLS,
  TILE_FLIP_H_BIT,
  TILE_W_2X,
  TILE_W_LOGICAL,
  semanticTileToSurface,
} from '@render/terrain/authoredTileField';
import {
  Sector1TerrainField,
  createTerrainFieldForSector,
  worldYToScreenY,
} from '@render/terrain/sectorTerrainField';
import { Sector2OceanField } from '@render/terrain/sector2Ocean';
import { Sector3FoundryField } from '@render/terrain/sector3Foundry';
import { Sector4DuneField } from '@render/terrain/sector4Dune';
import { Sector5ArcticField } from '@render/terrain/sector5Arctic';
import { Sector6SkyField } from '@render/terrain/sector6Sky';
import {
  TERRACE_BUF_H,
  TerrainRibbon,
  WATER_BUF_H,
  paintTerraceStripRgba,
} from '@render/terrain/terrainRibbon';
import {
  isNonSolidSurface,
  type SurfaceKind,
  type TerrainStamp,
} from '@render/terrain/types';
import { PixiRenderer } from '@render/renderer';
import { FX_SCALE } from '@sim/constants';
import { createWorldState } from '@sim/state/world';

const ALL_A11Y_MATRICES = [
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

const ALL_SIX_CORE_SECTORS: readonly SectorId[] = [
  'sec_1_emerald_foothills',
  'sec_2_azure_armada',
  'sec_3_foundry_rail',
  'sec_4_scorched_dune',
  'sec_5_frostbound_perimeter',
  'sec_6_sky_citadel',
];

const ALL_17_TILE_KINDS: readonly SemanticTileKind[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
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
        violations.push(
          `${label} px#${i / 4} rgb(${r},${g},${b}) S=${hsv.s.toFixed(3)} V=${hsv.v.toFixed(3)}`,
        );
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

/**
 * Build a rich 20×34 test tilemap exercising ALL 17 `SemanticTileKind` tiles (`0..16`),
 * both normal and `0x80` H-flipped variants, water-neighbor auto-bevels on all 4 sides +
 * diagonal corners, crossroads (`5` × `6`), vertical & horizontal bridges (`7`), runways (`10`),
 * and forest groves (`4`).
 */
function buildShowcaseTilemap20x34(biomeId: SectorId = 'sec_1_emerald_foothills'): SectorTilemapDef {
  const rows = 34;
  const tiles = new Uint8Array(TILEMAP_COLS * rows);

  // Rows 0..16: each row showcases tile kind `r` (normal on even cols, H-flipped on odd cols)
  // interspersed with water_deep (0) and water_shallow (1) islands to trigger every shoreline bevel!
  for (let r = 0; r < 17; r++) {
    for (let c = 0; c < TILEMAP_COLS; c++) {
      const idx = r * TILEMAP_COLS + c;
      if (c === 0 || c === 19) {
        tiles[idx] = 0; // water_deep borders
      } else if (c === 1 || c === 18) {
        tiles[idx] = 1; // water_shallow shoal
      } else if (c === 9 && r % 2 === 0) {
        tiles[idx] = 0; // interior water_deep channel -> E/W/N/S/diagonal auto-bevels
      } else if (c === 10 && r % 2 === 1) {
        tiles[idx] = 1; // staggered interior water_shallow -> diagonal corner bevels
      } else {
        const flip = (c & 1) === 1 ? TILE_FLIP_H_BIT : 0;
        tiles[idx] = r | flip;
      }
    }
  }

  // Rows 17..33: structured Toaplan landmark strips
  for (let r = 17; r < rows; r++) {
    for (let c = 0; c < TILEMAP_COLS; c++) {
      const idx = r * TILEMAP_COLS + c;
      if (r === 17) {
        // Pure deep water strip (for N/S edge transitions)
        tiles[idx] = c === 5 || c === 6 ? 7 : 0; // vertical bridge crossing deep water
      } else if (r === 18) {
        // Coastal sand peninsula + shallow bay + bridge approaches
        tiles[idx] = c < 3 ? 0 : c < 5 ? 1 : c === 5 || c === 6 ? 5 : c < 10 ? 2 : c < 14 ? 3 : c < 17 ? 4 : 1;
      } else if (r === 19) {
        // Horizontal avenue intersecting vertical highway at col 5 & 6 + horizontal bridge over water
        tiles[idx] = c === 5 || c === 6 ? 5 : c >= 14 && c <= 16 ? 7 : c > 16 ? 0 : 6;
      } else if (r === 20 || r === 21) {
        // Dense city block district bordered by harbor quay & cliff
        tiles[idx] =
          c < 2 ? 0 : c < 4 ? 11 : c < 6 ? (11 | TILE_FLIP_H_BIT) : c < 8 ? 8 : c < 12 ? 9 : c < 16 ? 10 : c < 18 ? 16 : 0;
      } else if (r >= 22 && r <= 24) {
        // Multi-row airfield runway + tarmac apron + fortress wall + forest grove
        tiles[idx] =
          c < 4 ? 4 : c < 7 ? 9 : c < 11 ? 10 : c < 13 ? (10 | TILE_FLIP_H_BIT) : c < 16 ? 16 : c < 18 ? 11 : 1;
      } else if (r >= 25 && r <= 27) {
        // Arid desert dunes + sandstone cliffs + arctic ice shelf
        tiles[idx] =
          c < 2 ? 0 : c < 7 ? (c % 2 === 0 ? 12 : 12 | TILE_FLIP_H_BIT) : c < 10 ? 8 : c < 16 ? (c % 2 === 0 ? 13 : 13 | TILE_FLIP_H_BIT) : 1;
      } else if (r >= 28 && r <= 30) {
        // Giant dreadnought steel deck & foundry iron grating flanked by deep water
        tiles[idx] =
          c < 3 ? 0 : c < 10 ? (c % 2 === 0 ? 14 : 14 | TILE_FLIP_H_BIT) : c < 17 ? (c % 2 === 0 ? 15 : 15 | TILE_FLIP_H_BIT) : 0;
      } else {
        // Top fortress parapet wall + all 17 tiles packed cleanly across columns 0..16 + flipped extras
        tiles[idx] = c <= 16 ? (r % 2 === 0 ? c : c | TILE_FLIP_H_BIT) : 16;
      }
    }
  }

  return {
    cols: 20,
    rows,
    tiles,
    rowHeightPx: 16,
    biomeId,
  };
}

describe('Fire Sharker v0.6 Wave 2B — AuthoredTileTerrainField (2D Landmark Tilemap Renderer)', () => {
  it('Palette Law Audit: 20×34 tilemap with all 17 SemanticTileKinds, H-flips & water auto-bevels obeys S<=0.45, V<=0.48 & 0 forbidden magenta across all 6 core biomes (raw + 4 CVD/HC)', () => {
    const totalRows2x = 34 * 16 * RENDER_SCALE; // 1,088 native 2× rows
    const terraceBuf = new Uint8ClampedArray(RENDER_W * totalRows2x * 4);
    const deepBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);
    const waterBuf = new Uint8ClampedArray(RENDER_W * WATER_BUF_H * 4);

    for (const sectorId of ALL_SIX_CORE_SECTORS) {
      const theme = biomeForSector(sectorId);
      const tilemap = buildShowcaseTilemap20x34(sectorId);
      const field = new AuthoredTileTerrainField(sectorId, tilemap);

      // 1. Audit full 540 × 1088 L0c_Terrace rasterization
      terraceBuf.fill(0);
      paintTerraceStripRgba({
        out: terraceBuf,
        width: RENDER_W,
        bufferHeight: totalRows2x,
        minWorldRow2x: 0,
        maxWorldRow2x: totalRows2x - 1,
        field,
        theme,
        toroidal: false,
        premultiply: false,
      });
      const terraceAudit = auditTerrainRgbaBuffer(terraceBuf, `L0c_${sectorId}`);
      expect(terraceAudit.checkedPixels, `L0c_${sectorId} opaque pixel count`).toBeGreaterThan(450_000);
      expect(terraceAudit.violations, `L0c_${sectorId} Palette Law`).toEqual([]);

      // 2. Audit full-width L0a deep backdrop & L0b water backdrop (including S1/S4/S5 where hasRiverGorge=true!)
      deepBuf.fill(0);
      field.paintDeepBackdrop(deepBuf, theme, false);
      const deepAudit = auditTerrainRgbaBuffer(deepBuf, `L0a_${sectorId}`);
      // Full 540×780 = 421,200 opaque pixels (never clipped to S1's west 140px river strip!)
      expect(deepAudit.checkedPixels, `L0a_${sectorId} full-width coverage`).toBe(RENDER_W * WATER_BUF_H);
      expect(deepAudit.violations, `L0a_${sectorId} Palette Law`).toEqual([]);

      waterBuf.fill(0);
      field.paintWaterBackdrop(waterBuf, theme, false);
      const waterAudit = auditTerrainRgbaBuffer(waterBuf, `L0b_${sectorId}`);
      expect(waterAudit.checkedPixels, `L0b_${sectorId} full-width coverage`).toBe(RENDER_W * WATER_BUF_H);
      expect(waterAudit.violations, `L0b_${sectorId} Palette Law`).toEqual([]);
    }
  });

  it('sampleSurface() accurately maps all 17 SemanticTileKinds to canonical SurfaceKinds and enforces water non-solid classification', () => {
    const expectedSurface: Readonly<Record<SemanticTileKind, SurfaceKind>> = {
      0: 'water',
      1: 'water',
      2: 'sand',
      3: 'turf',
      4: 'forest',
      5: 'road',
      6: 'road',
      7: 'bridge',
      8: 'concrete',
      9: 'concrete',
      10: 'concrete',
      11: 'concrete',
      12: 'sand',
      13: 'ice',
      14: 'deck',
      15: 'deck',
      16: 'concrete',
      17: 'concrete',
      18: 'bridge',
      19: 'concrete',
      20: 'deck',
      21: 'road',
      22: 'sand',
      23: 'concrete',
      24: 'deck',
    };

    // Build a 20×4 tilemap putting kinds 0..16 in cols 0..16 of row 0 (normal) and row 1 (H-flipped)
    const tiles = new Uint8Array(TILEMAP_COLS * 4);
    for (let k = 0; k <= 16; k++) {
      tiles[0 * TILEMAP_COLS + k] = k;
      tiles[1 * TILEMAP_COLS + k] = k | TILE_FLIP_H_BIT;
    }
    const field = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 4,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });

    for (const kind of ALL_17_TILE_KINDS) {
      expect(semanticTileToSurface(kind)).toBe(expectedSurface[kind]);

      // Sample normal tile in row 0 (worldY = 8 -> screenY = PLAYFIELD_H - 8 at scrollPx = 0)
      const cx = (kind + 0.5) * TILE_W_LOGICAL;
      const surfaceNormal = field.sampleSurface(cx, PLAYFIELD_H - 8, 0);
      expect(surfaceNormal, `kind ${kind} normal`).toBe(expectedSurface[kind]);

      // Sample H-flipped tile in row 1 (worldY = 24 -> screenY = PLAYFIELD_H - 24 at scrollPx = 0)
      const surfaceFlipped = field.sampleSurface(cx, PLAYFIELD_H - 24, 0);
      expect(surfaceFlipped, `kind ${kind} H-flipped`).toBe(expectedSurface[kind]);

      if (kind === 0 || kind === 1) {
        expect(isNonSolidSurface(surfaceNormal), `kind ${kind} isNonSolid`).toBe(true);
      } else {
        expect(isNonSolidSurface(surfaceNormal), `kind ${kind} isSolid`).toBe(false);
      }
    }
  });

  it('water_deep (0) paints 100% transparent alpha=0, water_shallow (1) paints translucent shoal tint, and solid tiles paint opaque interior pixels', () => {
    const tiles = new Uint8Array(TILEMAP_COLS * 3);
    // Row 0..2: col 0 = water_deep (0), col 1 = water_shallow (1), col 2..19 = grass (3)
    for (let r = 0; r < 3; r++) {
      tiles[r * TILEMAP_COLS + 0] = 0;
      tiles[r * TILEMAP_COLS + 1] = 1;
      for (let c = 2; c < TILEMAP_COLS; c++) {
        tiles[r * TILEMAP_COLS + c] = 3;
      }
    }
    const field = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 3,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });
    const theme = biomeForSector('sec_1_emerald_foothills');
    const stripH = 32; // row 1 (worldRow2x 32..63)
    const buf = new Uint8ClampedArray(RENDER_W * stripH * 4);
    field.paintTerraceRows({
      out: buf,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 32,
      maxWorldRow2x: 63,
      theme,
      toroidal: false,
      premultiply: false,
    });

    // Every single pixel in col 0 (water_deep) has alpha === 0
    for (let y = 0; y < stripH; y++) {
      for (let x = 0; x < TILE_W_2X; x++) {
        const idx = (y * RENDER_W + x) * 4;
        expect(buf[idx + 3], `water_deep (${x},${y}) alpha`).toBe(0);
      }
    }

    // Every pixel in col 1 (water_shallow) is translucent (0 < alpha < 255)
    for (let y = 0; y < stripH; y++) {
      for (let x = TILE_W_2X; x < TILE_W_2X * 2; x++) {
        const idx = (y * RENDER_W + x) * 4;
        const a = buf[idx + 3]!;
        expect(a, `water_shallow (${x},${y}) alpha`).toBeGreaterThan(0);
        expect(a, `water_shallow (${x},${y}) alpha`).toBeLessThan(255);
      }
    }

    // Interior of col 5 (grass surrounded by grass) is 100% opaque (alpha === 255)
    for (let y = 0; y < stripH; y++) {
      for (let x = TILE_W_2X * 5; x < TILE_W_2X * 6; x++) {
        const idx = (y * RENDER_W + x) * 4;
        expect(buf[idx + 3], `grass (${x},${y}) alpha`).toBe(255);
      }
    }
  });

  it('supports bit 0x80 horizontal tile mirroring cleanly (`colLocalX = 26 - localX`) and auto-bevels water edges', () => {
    const theme = biomeForSector('sec_1_emerald_foothills');
    const stripH = 32;

    // 1. Verify exact horizontal mirror on asymmetric tile (11 = city_block) surrounded by identical tiles
    const tilesNormal = new Uint8Array(TILEMAP_COLS * 3).fill(11);
    const tilesFlipped = new Uint8Array(TILEMAP_COLS * 3).fill(11);
    tilesFlipped[1 * TILEMAP_COLS + 5] = 11 | TILE_FLIP_H_BIT;

    const fNorm = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 3,
      tiles: tilesNormal,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });
    const fFlip = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 3,
      tiles: tilesFlipped,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });

    const bufNorm = new Uint8ClampedArray(RENDER_W * stripH * 4);
    const bufFlip = new Uint8ClampedArray(RENDER_W * stripH * 4);
    fNorm.paintTerraceRows({
      out: bufNorm,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 32,
      maxWorldRow2x: 63,
      theme,
    });
    fFlip.paintTerraceRows({
      out: bufFlip,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 32,
      maxWorldRow2x: 63,
      theme,
    });

    const colStart = 5 * TILE_W_2X;
    let asymmetricPx = 0;
    for (let y = 0; y < stripH; y++) {
      for (let lx = 0; lx < TILE_W_2X; lx++) {
        const idxN = (y * RENDER_W + colStart + lx) * 4;
        const idxF = (y * RENDER_W + colStart + (TILE_W_2X - 1 - lx)) * 4;
        const idxSameX = (y * RENDER_W + colStart + lx) * 4;
        // Exact mirrored RGBA match!
        expect(bufFlip[idxF]).toBe(bufNorm[idxN]);
        expect(bufFlip[idxF + 1]).toBe(bufNorm[idxN + 1]);
        expect(bufFlip[idxF + 2]).toBe(bufNorm[idxN + 2]);
        expect(bufFlip[idxF + 3]).toBe(bufNorm[idxN + 3]);

        if (
          bufFlip[idxSameX] !== bufNorm[idxN] ||
          bufFlip[idxSameX + 1] !== bufNorm[idxN + 1] ||
          bufFlip[idxSameX + 2] !== bufNorm[idxN + 2]
        ) {
          asymmetricPx++;
        }
      }
    }
    expect(asymmetricPx).toBeGreaterThan(100);

    // 2. Verify auto-beveling quay wall when solid tarmac (9) borders water_deep (0) on all 4 sides
    const tilesLand = new Uint8Array(TILEMAP_COLS * 3).fill(9);
    const tilesIsland = new Uint8Array(TILEMAP_COLS * 3).fill(0);
    tilesIsland[1 * TILEMAP_COLS + 5] = 9; // single tarmac pier surrounded by water on N, S, W, E

    const fLand = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 3,
      tiles: tilesLand,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });
    const fIsland = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 3,
      tiles: tilesIsland,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });

    const bufLand = new Uint8ClampedArray(RENDER_W * stripH * 4);
    const bufIsland = new Uint8ClampedArray(RENDER_W * stripH * 4);
    fLand.paintTerraceRows({ out: bufLand, width: RENDER_W, bufferHeight: stripH, minWorldRow2x: 32, maxWorldRow2x: 63, theme });
    fIsland.paintTerraceRows({ out: bufIsland, width: RENDER_W, bufferHeight: stripH, minWorldRow2x: 32, maxWorldRow2x: 63, theme });

    let edgeDiffs = 0;
    let interiorDiffs = 0;
    for (let y = 0; y < stripH; y++) {
      for (let lx = 0; lx < TILE_W_2X; lx++) {
        const idx = (y * RENDER_W + colStart + lx) * 4;
        const diff =
          bufIsland[idx] !== bufLand[idx] ||
          bufIsland[idx + 1] !== bufLand[idx + 1] ||
          bufIsland[idx + 2] !== bufLand[idx + 2] ||
          bufIsland[idx + 3] !== bufLand[idx + 3];
        const isEdge = lx < 5 || lx >= TILE_W_2X - 5 || y < 5 || y >= stripH - 5;
        if (isEdge && diff) edgeDiffs++;
        if (!isEdge && diff) interiorDiffs++;
      }
    }
    expect(edgeDiffs).toBeGreaterThan(250);
    expect(interiorDiffs).toBe(0);
  });

  it('produces bit-identical deterministic rasterization across independent passes and clamps out-of-bounds scroll safely', () => {
    const tilemap = buildShowcaseTilemap20x34('sec_3_foundry_rail');
    const theme = biomeForSector('sec_3_foundry_rail');

    const fieldA = new AuthoredTileTerrainField('sec_3_foundry_rail', tilemap);
    const fieldB = new AuthoredTileTerrainField('sec_3_foundry_rail', tilemap);

    const stripH = 192;
    const bufA = new Uint8ClampedArray(RENDER_W * stripH * 4);
    const bufB = new Uint8ClampedArray(RENDER_W * stripH * 4);

    // Include negative worldRow2x (below row 0) and above-max worldRow2x (past row 33)
    const ranges: readonly [number, number][] = [
      [-64, -64 + stripH - 1],
      [256, 256 + stripH - 1],
      [34 * 32 - 32, 34 * 32 - 32 + stripH - 1],
    ];

    for (const [minRow, maxRow] of ranges) {
      bufA.fill(0);
      bufB.fill(0);
      fieldA.paintTerraceRows({
        out: bufA,
        width: RENDER_W,
        bufferHeight: stripH,
        minWorldRow2x: minRow,
        maxWorldRow2x: maxRow,
        theme,
      });
      fieldB.paintTerraceRows({
        out: bufB,
        width: RENDER_W,
        bufferHeight: stripH,
        minWorldRow2x: minRow,
        maxWorldRow2x: maxRow,
        theme,
      });

      let mismatches = 0;
      for (let i = 0; i < bufA.length; i++) {
        if (bufA[i] !== bufB[i]) mismatches++;
      }
      expect(mismatches, `deterministic range [${minRow}, ${maxRow}]`).toBe(0);
    }

    // Out-of-bounds scrollPx clamping in sampleSurface() (`scrollPx < 0` clamps to row 0, `scrollPx > max` clamps to row 33)
    const row0Col4 = fieldA.sampleSurface(4.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0);
    expect(fieldA.sampleSurface(4.5 * TILE_W_LOGICAL, PLAYFIELD_H, -500)).toBe(row0Col4);
    expect(fieldA.sampleSurface(-50, PLAYFIELD_H, -500)).toBe('water'); // col 0 of row 0 is water_deep (0)

    const topRowCol17 = fieldA.sampleSurface(17.5 * TILE_W_LOGICAL, 8, 34 * 16);
    expect(topRowCol17).toBe('concrete'); // row 33 col 17 is fortress_wall (16)
    expect(fieldA.sampleSurface(17.5 * TILE_W_LOGICAL, 0, 99_999)).toBe('concrete');
    expect(fieldA.sampleSurface(PLAYFIELD_W + 100, 0, 99_999)).toBe('concrete'); // col 19 of row 33 is 16
  });

  it('emits deterministic circular canopy stamps strictly on forest (4) tiles via queryCanopiesNear & queryCanopiesInWorldYRange', () => {
    const tiles = new Uint8Array(TILEMAP_COLS * 6).fill(3); // grass everywhere
    // Place 3 forest tiles on row 2
    tiles[2 * TILEMAP_COLS + 4] = 4;
    tiles[2 * TILEMAP_COLS + 10] = 4 | TILE_FLIP_H_BIT;
    tiles[2 * TILEMAP_COLS + 15] = 4;

    const fieldA = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 6,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });
    const fieldB = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
      cols: 20,
      rows: 6,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    });

    const stampsA: TerrainStamp[] = [];
    const stampsB: TerrainStamp[] = [];
    const countA = fieldA.queryCanopiesInWorldYRange(0, 6 * 16, stampsA);
    const countB = fieldB.queryCanopiesInWorldYRange(0, 6 * 16, stampsB);

    expect(countA).toBe(3);
    expect(countB).toBe(3);
    expect(stampsA).toEqual(stampsB);
    for (const s of stampsA) {
      expect(s.kind).toBe('canopy');
      expect(s.radius).toBeGreaterThanOrEqual(7);
      expect(s.radius).toBeLessThanOrEqual(11);
    }

    // queryCanopiesNear locates the forest canopy at col 10, row 2 (worldY ≈ 40) and reuses out array
    const nearOut: TerrainStamp[] = [];
    const scrollPx = 0;
    const screenY = worldYToScreenY(2.5 * 16, scrollPx);
    const nearForest = fieldA.queryCanopiesNear(10.5 * TILE_W_LOGICAL, screenY, scrollPx, 8, nearOut);
    expect(nearForest).toBeGreaterThanOrEqual(1);
    expect(nearOut[0]!.id).toBe(2 * TILEMAP_COLS + 10 + 1);

    // Far away on grass (row 5, col 2) emits 0 canopies
    const nearGrass = fieldA.queryCanopiesNear(2.5 * TILE_W_LOGICAL, worldYToScreenY(5.5 * 16, scrollPx), scrollPx, 4, nearOut);
    expect(nearGrass).toBe(0);
    expect(nearOut).toHaveLength(0);
  });

  it('createTerrainFieldForSector() instantiates AuthoredTileTerrainField when tilemap is provided and preserves all S1–S6 procedural fields otherwise', () => {
    const tilemap = buildShowcaseTilemap20x34('sec_2_azure_armada');
    const authored = createTerrainFieldForSector('sec_2_azure_armada', tilemap);
    expect(authored).toBeInstanceOf(AuthoredTileTerrainField);
    expect(authored.currentSectorId).toBe('sec_2_azure_armada');
    expect(authored.waterCorridorBounds2x()).toBeNull();
    expect(authored.hasDecorativeTrain).toBe(false);
    expect(authored.findBridgeNear(100, 100, 0)).toBeNull();

    // Verify lifecycle methods (`observeTimeline`, `reset`, `setDestroyedBridges` / `setCollapsedBridgeIds`)
    const authoredTyped = authored as AuthoredTileTerrainField;
    authoredTyped.observeTimeline('sec_2_azure_armada', 0, 0);
    const rev1 = authoredTyped.getLedgerRevision();
    expect(rev1).toBeGreaterThanOrEqual(1);
    expect(authoredTyped.wasLastTransitionJump()).toBe(false);
    authoredTyped.observeTimeline('sec_2_azure_armada', 1, 120);
    expect(authoredTyped.getLedgerRevision()).toBe(rev1 + 1);
    expect(authoredTyped.wasLastTransitionJump()).toBe(false);

    const collapsed = new Set<number>([1, 2]);
    authoredTyped.setCollapsedBridgeIds(collapsed);
    expect(authoredTyped.getDestroyedBridges()).toBe(collapsed);

    const genBefore = authoredTyped.getResetGeneration();
    authoredTyped.reset();
    expect(authoredTyped.getResetGeneration()).toBe(genBefore + 1);
    expect(authoredTyped.wasLastTransitionJump()).toBe(true);
    expect(authoredTyped.getDestroyedBridges()).toBeNull();

    // Without tilemap, falls back cleanly to existing S1–S6 procedural terrain fields
    expect(createTerrainFieldForSector('sec_1_emerald_foothills')).toBeInstanceOf(Sector1TerrainField);
    expect(createTerrainFieldForSector('sec_2_azure_armada')).toBeInstanceOf(Sector2OceanField);
    expect(createTerrainFieldForSector('sec_3_foundry_rail')).toBeInstanceOf(Sector3FoundryField);
    expect(createTerrainFieldForSector('sec_4_scorched_dune')).toBeInstanceOf(Sector4DuneField);
    expect(createTerrainFieldForSector('sec_5_frostbound_perimeter')).toBeInstanceOf(Sector5ArcticField);
    expect(createTerrainFieldForSector('sec_6_sky_citadel')).toBeInstanceOf(Sector6SkyField);
  });

  it('integrates with TerrainRibbon with ZERO extra VRAM (reusing the 3 toroidal 540×780 RGBA buffers)', () => {
    const tiles = new Uint8Array(TILEMAP_COLS * 30);
    // Tilemap without forest tiles on S2 theme so TerrainRibbon allocates strictly the 3 toroidal buffers
    for (let i = 0; i < tiles.length; i++) {
      const col = i % TILEMAP_COLS;
      tiles[i] = col < 4 ? 0 : col < 6 ? 1 : col < 10 ? 2 : col < 15 ? 9 : 14;
    }
    const field = new AuthoredTileTerrainField('sec_2_azure_armada', {
      cols: 20,
      rows: 30,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_2_azure_armada',
    });
    const theme = biomeForSector('sec_2_azure_armada');
    const parentL0 = new Container({ label: 'L0_Terrain_authored' });
    const ribbon = new TerrainRibbon(parentL0, field, theme);

    // Strictly 3 toroidal buffers: L0a + L0b + L0c = 3 × 540 × 780 × 4 = 5,054,400 bytes (ZERO extra VRAM!)
    const expectedToroidalBytes =
      RENDER_W * WATER_BUF_H * 4 + RENDER_W * WATER_BUF_H * 4 + RENDER_W * TERRACE_BUF_H * 4;
    expect(ribbon.getVramBytes()).toBe(expectedToroidalBytes);
    expect(ribbon.getGpuSources()).toHaveLength(3);

    // Scroll smoothly across 60 frames and inspect visible 540×720 terrace viewport
    for (let f = 0; f < 60; f++) {
      const scrollPx = f * 4;
      field.observeTimeline('sec_2_azure_armada', 0, scrollPx);
      ribbon.update({ scrollPx });
    }
    const visible = ribbon.readVisibleTerraceRgba(60);
    expect(visible.length).toBe(RENDER_W * RENDER_H * 4);
    let transparentPx = 0;
    let opaquePx = 0;
    for (let i = 3; i < visible.length; i += 4) {
      if (visible[i]! === 0) transparentPx++;
      else if (visible[i]! === 255) opaquePx++;
    }
    expect(transparentPx).toBeGreaterThan(50_000); // cols 0..3 deep water
    expect(opaquePx).toBeGreaterThan(200_000); // cols 6..19 solid land

    ribbon.destroy();
  });

  it('paints all 17 SemanticTileKind values with genuinely distinct visual signatures', () => {
    const theme = biomeForSector('sec_1_emerald_foothills');
    const stripH = 32;
    const snapshots: Uint8ClampedArray[] = [];

    for (const kind of ALL_17_TILE_KINDS) {
      const tiles = new Uint8Array(TILEMAP_COLS * 3).fill(kind);
      const field = new AuthoredTileTerrainField('sec_1_emerald_foothills', {
        cols: 20,
        rows: 3,
        tiles,
        rowHeightPx: 16,
        biomeId: 'sec_1_emerald_foothills',
      });
      const buf = new Uint8ClampedArray(RENDER_W * stripH * 4);
      field.paintTerraceRows({
        out: buf,
        width: RENDER_W,
        bufferHeight: stripH,
        minWorldRow2x: 32,
        maxWorldRow2x: 63,
        theme,
      });
      // Extract single 27×32 tile at col 5
      const tileSnap = new Uint8ClampedArray(TILE_W_2X * stripH * 4);
      for (let y = 0; y < stripH; y++) {
        const srcOff = (y * RENDER_W + 5 * TILE_W_2X) * 4;
        tileSnap.set(buf.subarray(srcOff, srcOff + TILE_W_2X * 4), y * TILE_W_2X * 4);
      }
      snapshots.push(tileSnap);
    }

    // Every pair of tile kinds (0..16) differs across dozens of pixels
    for (let i = 0; i < snapshots.length; i++) {
      for (let j = i + 1; j < snapshots.length; j++) {
        const a = snapshots[i]!;
        const b = snapshots[j]!;
        let diffPx = 0;
        for (let k = 0; k < a.length; k += 4) {
          if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2] || a[k + 3] !== b[k + 3]) {
            diffPx++;
          }
        }
        expect(diffPx, `tile kind ${i} vs ${j}`).toBeGreaterThan(40);
      }
    }
  });

  it('Wave 2 Rem-2B P1-3: stage-local scrollOriginPx=4608 samples row 0 at scrollPx=4608, offsets canopies, and matches scrollOriginPx=0 byte-for-byte in paintTerraceRows', () => {
    const rows = 34;
    const tiles = new Uint8Array(TILEMAP_COLS * rows);
    // Distinctive landmark row 0 vs last row (rows - 1):
    // Row 0: cols 0..5 = runway (10 -> concrete), cols 6..11 = coast_sand (2 -> sand), cols 12..19 = forest (4 -> forest)
    // Rows 1..32: grass (3)
    // Last row (row 33): pure water_deep (0 -> water)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < TILEMAP_COLS; c++) {
        const idx = r * TILEMAP_COLS + c;
        if (r === 0) {
          tiles[idx] = c < 6 ? 10 : c < 12 ? 2 : 4;
        } else if (r === rows - 1) {
          tiles[idx] = 0;
        } else {
          tiles[idx] = 3;
        }
      }
    }
    const tilemap: SectorTilemapDef = {
      cols: 20,
      rows,
      tiles,
      rowHeightPx: 16,
      biomeId: 'sec_1_emerald_foothills',
    };
    const theme = biomeForSector('sec_1_emerald_foothills');
    const stage1 = new AuthoredTileTerrainField('classic_s1', tilemap, theme);
    const stage2 = new AuthoredTileTerrainField('classic_s2', tilemap, theme);

    const originPx = 4608;
    stage2.setScrollOriginPx(originPx);
    expect(stage2.getScrollOriginPx()).toBe(originPx);

    // At scrollPx = 4608, Stage 2 samples row 0 landmarks (NOT clamped last row 33 water!)
    expect(stage2.sampleSurface(2.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, originPx)).toBe('concrete');
    expect(stage2.sampleSurface(8.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, originPx)).toBe('sand');
    expect(stage2.sampleSurface(15.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, originPx)).toBe('forest');
    // And sampling past the end of Stage 2 (4608 + 33 * 16 + 8) reaches row 33 water
    expect(stage2.sampleSurfaceAtWorld(2.5 * TILE_W_LOGICAL, originPx + (rows - 1) * 16 + 8)).toBe('water');

    // Forest canopies on row 0 are shifted by +4608 in worldY and match Stage 1 canopies identically
    const c1: TerrainStamp[] = [];
    const c2: TerrainStamp[] = [];
    expect(stage1.queryCanopiesInWorldYRange(0, 32, c1)).toBe(8);
    expect(stage2.queryCanopiesInWorldYRange(originPx, originPx + 32, c2)).toBe(8);
    expect(c2.map((s) => ({ ...s, worldY: s.worldY - originPx }))).toEqual(c1);

    const near1: TerrainStamp[] = [];
    const near2: TerrainStamp[] = [];
    const screenY = worldYToScreenY(8, 0);
    expect(stage1.queryCanopiesNear(15.5 * TILE_W_LOGICAL, screenY, 0, 8, near1)).toBeGreaterThanOrEqual(1);
    expect(stage2.queryCanopiesNear(15.5 * TILE_W_LOGICAL, screenY, originPx, 8, near2)).toBe(near1.length);
    expect(near2[0]!.worldY).toBe(near1[0]!.worldY + originPx);

    // paintTerraceRows with scrollOriginPx = 4608 on worldRow2x = 9216..9239 matches scrollOriginPx = 0 on 0..23 byte-for-byte!
    const stripH = 24;
    const buf0 = new Uint8ClampedArray(RENDER_W * stripH * 4);
    const bufStage2 = new Uint8ClampedArray(RENDER_W * stripH * 4);
    stage1.paintTerraceRows({
      out: buf0,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 0,
      maxWorldRow2x: 23,
      theme,
      toroidal: false,
      premultiply: false,
    });
    stage2.paintTerraceRows({
      out: bufStage2,
      width: RENDER_W,
      bufferHeight: stripH,
      minWorldRow2x: 9216,
      maxWorldRow2x: 9239,
      theme,
      toroidal: false,
      premultiply: false,
    });
    let diffBytes = 0;
    for (let i = 0; i < buf0.length; i++) {
      if (buf0[i] !== bufStage2[i]) diffBytes++;
    }
    expect(diffBytes).toBe(0);

    // reset() restores scrollOriginPx to 0
    stage2.reset();
    expect(stage2.getScrollOriginPx()).toBe(0);
  });

  it('Wave 2 Rem-2B P1-3: maps water tiles (0/1) to slag on iron_rail and cloud_abyss on sky_armada via biome waterMode', () => {
    const tiles = new Uint8Array(TILEMAP_COLS * 2);
    tiles[0] = 0; // water_deep
    tiles[1] = 1; // water_shallow
    tiles[2] = 14; // steel_deck

    const foundryMap: SectorTilemapDef = { cols: 20, rows: 2, tiles, rowHeightPx: 16, biomeId: 'sec_3_foundry_rail' };
    const skyMap: SectorTilemapDef = { cols: 20, rows: 2, tiles, rowHeightPx: 16, biomeId: 'sec_6_sky_citadel' };
    const oceanMap: SectorTilemapDef = { cols: 20, rows: 2, tiles, rowHeightPx: 16, biomeId: 'sec_2_azure_armada' };

    expect(semanticTileToSurface(0, 'slag')).toBe('slag');
    expect(semanticTileToSurface(1, 'slag')).toBe('slag');
    expect(semanticTileToSurface(0, 'cloud_abyss')).toBe('cloud_abyss');
    expect(semanticTileToSurface(1, 'cloud_abyss')).toBe('cloud_abyss');

    // Via createTerrainFieldForSector (passes biomeForSector(sectorId)) across both Core & Classic sector IDs
    for (const sectorId of ['sec_3_foundry_rail', 'classic_s4', 'classic_s8'] as const) {
      const f = createTerrainFieldForSector(sectorId, foundryMap);
      expect(f.sampleSurface(0.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 0`).toBe('slag');
      expect(f.sampleSurface(1.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 1`).toBe('slag');
      expect(f.sampleSurface(2.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 14`).toBe('deck');
      expect(isNonSolidSurface(f.sampleSurface(0.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0))).toBe(true);
    }

    for (const sectorId of ['sec_6_sky_citadel', 'classic_s10'] as const) {
      const f = createTerrainFieldForSector(sectorId, skyMap);
      expect(f.sampleSurface(0.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 0`).toBe('cloud_abyss');
      expect(f.sampleSurface(1.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 1`).toBe('cloud_abyss');
      expect(f.sampleSurface(2.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0), `${sectorId} tile 14`).toBe('deck');
      expect(isNonSolidSurface(f.sampleSurface(0.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0))).toBe(true);
    }

    const oceanField = createTerrainFieldForSector('sec_2_azure_armada', oceanMap);
    expect(oceanField.sampleSurface(0.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0)).toBe('water');
    expect(oceanField.sampleSurface(1.5 * TILE_W_LOGICAL, PLAYFIELD_H - 8, 0)).toBe('water');
  });

  it('Wave 2 Rem-2B: PixiRenderer.setActiveSectorTilemap avoids redundant rebuilds and syncs sectorStartScrollPxFx on Stage 2 transition', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const s1Map = buildShowcaseTilemap20x34('sec_1_emerald_foothills');
      const s2Map = buildShowcaseTilemap20x34('sec_4_scorched_dune');
      renderer.setActiveSectorTilemap('classic_s1', s1Map);
      renderer.setActiveSectorTilemap('classic_s2', s2Map);
      renderer.mountRuntimeResources({ initialSectorId: 'classic_s1' });

      const initialField = renderer.getTerrainField();
      expect(initialField).toBeInstanceOf(AuthoredTileTerrainField);

      // Passing identical tilemap ref is a strict no-op (no rebuild/repaint!)
      renderer.setActiveSectorTilemap('classic_s1', s1Map);
      expect(renderer.getTerrainField()).toBe(initialField);

      // Sim tick transitioning into classic_s2 with sectorStartScrollPxFx = 4608 syncs scrollOriginPx === 4608
      const loadout: ResolvedPilotLoadout = {
        ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
        airframeId: 'chassis_balanced',
        primaryWeaponId: 'wpn_spread',
        primaryEvolutionId: null,
        secondaryWeaponId: 'wpn_beam',
        secondaryEvolutionId: null,
        shieldCore: null,
        wingman: null,
        ordnance: null,
        avionics: null,
        weaponMasteryBps: 0,
        verticalDpsBonusBps: 0,
        capacitorRateBonusBps: 0,
        maxShieldCharges: 2,
        startingBombs: 1,
        maxBombs: 2,
        moveSpeedFx: 560,
        focusSpeedFx: 280,
        swapRampTicks: 24,
        avionicsCooldownTicks: 600,
        bombBossDamageCapSub: 60_000,
        empBulletCap: 50,
        shatterLockoutTicks: 180,
        flags: 0,
      };
      const world = createWorldState({
        contentHash: 1,
        runSeed: 1,
        mode: 'solo',
        sectorId: 'sec_1_emerald_foothills',
        sectorIndex: 0,
        loadouts: [loadout, null],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
        initialRerolls: 1,
      });
      world.timeline.sectorId = 'classic_s2' as SectorId;
      world.timeline.totalScrollPxFx = 4608 * FX_SCALE;
      world.timeline.sectorStartScrollPxFx = 4608 * FX_SCALE;
      world.tick = 100;
      renderer.onSimTick(world);

      const stage2Field = renderer.getTerrainField();
      expect(stage2Field).toBeInstanceOf(AuthoredTileTerrainField);
      expect((stage2Field as AuthoredTileTerrainField).getScrollOriginPx()).toBe(4608);
    } finally {
      renderer.dispose();
    }
  });
});
