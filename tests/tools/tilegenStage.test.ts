// tools/tilegen/stage: a stage kit in the roll-out shape (assets/tiles/<stage>/kit.{png,json}, exact stage-palette
// colours) drops into the pipeline through the template config, with another sea tone ramp, and the result decodes in
// the runtime within the RAM cap. (Stage 2 byte-identity: `node tools/tilegen/stage/build.mjs classic_s2 --check`.)
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { SPECIAL_BASE, SPECIAL_COUNT } from '@render/terrain/stageTiles/geometry';
import { DEFAULT_STAGE_TILE_OPTIONS, STAGE_TILE_RAM_CAP, decodeStageTiles, stageTileRamBytes, type StageMapJson, type StageTilesetJson } from '@render/terrain/stageTiles/registry';
import { encodePng } from '../../tools/gfx/png.mjs';
import { smokeStage } from '../../tools/tilegen/stage/smoke.mjs';

const tool = (path: string) => import(/* @vite-ignore */ new URL(`../../tools/${path}`, import.meta.url).href);
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tilegen-test-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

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

  it('rejects a bad ramp or stage, and a failing build, without leaving a scratch directory', () => {
    const left = () => readdirSync(tmpdir()).filter((f) => f.startsWith('tilegen-smoke-'));
    const before = left();
    expect(() => smokeStage({ ramp: 'unknown' as never })).toThrow("unknown sea ramp 'unknown'");
    expect(() => smokeStage({ ramp: 'toString' as never })).toThrow('unknown sea ramp');
    expect(() => smokeStage({ stage: '../evil' })).toThrow("invalid stage '../evil'");
    expect(() => smokeStage({ stage: 'no_such_stage' })).toThrow();
    expect(left()).toEqual(before);
  });
});

describe('edgeDist', () => {
  it('measures to the nearest lower pixel around (x, y) and prefers the south-east side on ties', async () => {
    const { edgeDist, quadUpper } = await tool('tilegen/stage/coded.mjs');
    const land = (x: number, y: number) => x >= 4 && x < 12 && y >= 4 && y < 12;
    const at = (x: number, y: number, max = 3) => edgeDist(land, x, y, max);
    expect(at(4, 8)).toMatchObject({ d: 1, sx: -1 }); // west edge
    expect(at(8, 4)).toMatchObject({ d: 1, sy: -1 }); // north edge
    expect(at(11, 8)).toMatchObject({ d: 1, sx: 1 }); // east edge
    expect(at(8, 11)).toMatchObject({ d: 1, sy: 1 }); // south edge
    expect(at(11, 11)).toEqual({ d: 1, sx: 1, sy: 1 });
    expect(at(6, 8)).toMatchObject({ d: 3, sx: -3 });
    expect(at(8, 8)).toEqual({ d: 99, sx: 0, sy: 0 });
    // Wang mask 3 (both north corners upper): the shaded lip runs along the south edge of every column, seams included.
    const north = (x: number, y: number) => quadUpper(3, x, y);
    for (let x = 0; x < 16; x++) {
      expect(edgeDist(north, x, 7, 2), `x ${x}`).toEqual({ d: 1, sx: 1, sy: 1 });
      expect(edgeDist(north, x, 0, 2).d, `x ${x}`).toBe(99);
    }
  });
});

describe('strict source parsing', () => {
  it("texture mode 'exact' throws on a colour outside the targets, 'auto' falls back to ranks", async () => {
    const { loadNb3BiomeTexture } = await tool('tilegen/stage/nb3_biome_tiles.mjs');
    const root = scratch();
    const data = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 256; i++) data.set(i % 2 ? [10, 20, 30, 255] : [40, 50, 60, 255], i * 4);
    writeFileSync(join(root, 'exact.png'), encodePng({ width: 16, height: 16, data }));
    data.set([41, 50, 60, 255], 0);
    writeFileSync(join(root, 'stray.png'), encodePng({ width: 16, height: 16, data }));
    const P = { rgb: [null, [10, 20, 30], [40, 50, 60]] };
    const load = (file: string, mode: string) => loadNb3BiomeTexture(root, file, P, [1, 2], { mode });
    expect(new Set(load('exact.png', 'exact').grid)).toEqual(new Set([1, 2]));
    expect(() => load('stray.png', 'exact')).toThrow('#29323c is not one of the target colours');
    expect(() => load('stray.png', 'auto')).not.toThrow();
  });

  it('.pm coordinates and anchors must be two integers', async () => {
    const { parsePmFile } = await tool('pixelmask/lib.mjs');
    const file = resolve(scratch(), 'demo.pm');
    const parse = (anchor: string, patch: string, override: string) => {
      writeFileSync(file, `id: demo\nanchor: ${anchor}\nlegend:\n  X = shared.outline\ngrid:\n  XX\n  XX\npatch: ${patch}\n  X\noverrides:\n  ${override} = X\n`);
      return parsePmFile(file);
    };
    expect(parse('1, 1', '0, 1', '1, 0')).toMatchObject({ anchorX: 1, anchorY: 1, patches: [{ x: 0, y: 1 }], overrides: [{ x: 1, y: 0, chars: 'X' }] });
    for (const bad of ['1', '1,', '0.5, 0', 'a, 1', '1, 2, 3', 'Infinity, 0', '1e1, 0']) {
      expect(() => parse('1, 1', '0, 1', bad), `override ${bad}`).toThrow('invalid override coords');
      expect(() => parse(bad, '0, 1', '1, 0'), `anchor ${bad}`).toThrow('invalid anchor');
      expect(() => parse('1, 1', bad, '1, 0'), `patch ${bad}`).toThrow('invalid patch header');
    }
  });
});
