// tools/tilegen/stage: a stage kit in the roll-out shape (assets/tiles/<stage>/kit.{png,json}, exact stage-palette
// colours) drops into the pipeline through the template config, with another sea tone ramp, and the result decodes in
// the runtime within the RAM cap. (Stage 2 byte-identity: `node tools/tilegen/stage/build.mjs classic_s2 --check`.)
import { describe, expect, it } from 'vitest';
import { SPECIAL_BASE, SPECIAL_COUNT } from '@render/terrain/stageTiles/geometry';
import { DEFAULT_STAGE_TILE_OPTIONS, STAGE_TILE_RAM_CAP, decodeStageTiles, stageTileRamBytes, type StageMapJson, type StageTilesetJson } from '@render/terrain/stageTiles/registry';
import { smokeStage } from '../../tools/tilegen/stage/smoke.mjs';

describe('tilegen stage pipeline smoke (template config, synthetic kit)', () => {
  it('builds classic_s3 with a turquoise sea: 100% centre agreement, palette lock, runtime decode within 2 MB', () => {
    const { files, stats, palette } = smokeStage({ stage: 'classic_s3', ramp: 'tropicalTurquoise' });
    expect(stats.agreement.centreWaterSolid).toBe(1);
    expect(stats.agreement.area).toBeGreaterThanOrEqual(0.9);
    expect(stats.vertexMaterials[0]).toBeGreaterThan(0); // the stage has open sea
    const tileset = JSON.parse(files['assets/tiles/classic_s3/tileset.json']!.toString('utf8')) as StageTilesetJson & { waterCodes: [number, number] };
    const map = JSON.parse(files['assets/maps/classic_s3.json']!.toString('utf8')) as StageMapJson;
    expect(tileset.colors).toEqual(palette.map((h) => h.toLowerCase()));
    const data = decodeStageTiles({ def: { sectorId: 'classic_s3', load: () => Promise.reject(new Error('unused')) }, options: DEFAULT_STAGE_TILE_OPTIONS }, { tileset, map });
    for (const c of data.tiles) expect((c >= 1 && c <= palette.length) || (c >= SPECIAL_BASE && c < SPECIAL_BASE + SPECIAL_COUNT)).toBe(true);
    for (const c of data.sea.patterns) expect(c >= tileset.waterCodes[0] && c <= tileset.waterCodes[1]).toBe(true);
    expect(stageTileRamBytes(data)).toBeLessThanOrEqual(STAGE_TILE_RAM_CAP);
  }, 60_000);
});
