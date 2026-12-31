import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { flagProblem } from '../../tools/gfx/cli.mjs';
import { checkSpriteSheet, decodePng, encodePng, manifestMatchesWithoutImageSha, pngPixelsEqual } from '../../tools/gfx/png.mjs';
import { packSheet } from '../../tools/spritegen/pack.ts';

// Recompress the single IDAT emitted by encodePng, keeping its chunk length and CRC valid.
function recompress(png: Buffer, level: number): Buffer {
  const idat = png.indexOf('IDAT');
  const end = idat + 4 + png.readUInt32BE(idat - 4);
  const data = deflateSync(inflateSync(png.subarray(idat + 4, end)), { level });
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write('IDAT', 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return Buffer.concat([png.subarray(0, idat - 4), chunk, png.subarray(end + 4)]);
}

const image = { width: 32, height: 16, data: new Uint8Array(32 * 16 * 4).fill(96) };
const disk = recompress(encodePng(image), 1);
const rebuilt = recompress(encodePng(image), 9);
const manifest = (png: Buffer, x = 1) => JSON.stringify({
  imageSha256: createHash('sha256').update(png).digest('hex'),
  sprites: [{ x }],
});

describe('offline PNG checks', () => {
  it('accepts different compression of identical RGBA pixels', () => {
    expect(disk.equals(rebuilt)).toBe(false);
    expect(pngPixelsEqual(disk, rebuilt).equal).toBe(true);
  });

  it('rejects a single changed alpha byte', () => {
    const data = image.data.slice();
    data[3] = 97;
    expect(pngPixelsEqual(disk, encodePng({ ...image, data }))).toMatchObject({ equal: false, diffBytes: 1 });
  });

  it('rejects changed dimensions even with identical RGBA bytes', () => {
    const reshaped = encodePng({ ...image, width: 16, height: 32 });
    expect(pngPixelsEqual(disk, reshaped)).toMatchObject({ equal: false, widthA: 32, widthB: 16 });
  });

  it('accepts a different rebuilt hash while requiring the committed hash to match the disk PNG', () => {
    expect(manifestMatchesWithoutImageSha(manifest(disk), manifest(rebuilt), disk).equal).toBe(true);
    expect(manifestMatchesWithoutImageSha(manifest(rebuilt), manifest(rebuilt), disk).equal).toBe(false);
    expect(manifestMatchesWithoutImageSha('{"sprites":[{"x":1}]}', manifest(rebuilt), disk).equal).toBe(false);
  });

  it('compares every other field including nested sprite metadata', () => {
    expect(manifestMatchesWithoutImageSha(manifest(disk), manifest(rebuilt, 2), disk).equal).toBe(false);
    expect(manifestMatchesWithoutImageSha('{"x":1,"y":2}', '{"y":2,"x":1}', disk).equal).toBe(true);
  });

  it('checkSpriteSheet accepts another compression level but no pixel, digest or manifest text change', () => {
    const check = (diskManifest: string, rebuiltPng = rebuilt, rebuiltManifest = manifest(rebuiltPng)) =>
      () => checkSpriteSheet('demo', disk, rebuiltPng, diskManifest, rebuiltManifest);
    expect(check(manifest(disk))).not.toThrow();

    const data = image.data.slice();
    data[4 * 40] = 97;
    const flipped = encodePng({ ...image, data });
    expect(check(manifest(disk), flipped)).toThrow('demo/sheet.png: 1 RGBA bytes differ');
    expect(check(manifest(rebuilt))).toThrow('imageSha256 does not match the committed PNG');
    expect(check(manifest(disk), rebuilt, manifest(rebuilt, 2))).toThrow('manifest fields differ');
    expect(check(manifest(disk), rebuilt, `${manifest(rebuilt)}\n`)).toThrow('JSON text differs');
  });

  it('rejects empty dimensions and pixel data longer than the header allows', () => {
    const withHeader = (width: number, height: number) => {
      const png = Buffer.from(disk);
      png.writeUInt32BE(width, 16);
      png.writeUInt32BE(height, 20);
      png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
      return png;
    };
    expect(decodePng(withHeader(32, 16)).width).toBe(32);
    for (const [w, h] of [[0, 0], [0, 16], [32, 0]] as const) expect(() => decodePng(withHeader(w, h))).toThrow('invalid PNG dimensions');
    expect(() => decodePng(withHeader(4, 4))).toThrow();
    expect(() => decodePng(withHeader(100_000, 100_000))).toThrow('PNG too large');
  });
});

describe('generator command lines', () => {
  // Read-only: Node refuses every write, so a tool that gets past its argument check fails with ERR_ACCESS_DENIED.
  const readOnly = (...args: string[]) =>
    spawnSync(process.execPath, ['--no-warnings', '--permission', '--allow-fs-read=*', ...args], { encoding: 'utf8' });

  it('finds unknown flags, missing values and stray arguments', () => {
    const spec = { flags: ['--build'], values: ['--only'], optional: ['--preview'] };
    expect(flagProblem(['--build', '--only', 'a', '--preview', '--', '--only', 'b'], spec)).toBeNull();
    expect(flagProblem(['--check'], spec)).toContain('--check is not supported');
    expect(flagProblem(['--biuld'], spec)).toBe('unknown flag --biuld');
    expect(flagProblem(['--only', '--build'], spec)).toBe('--only needs a value');
    expect(flagProblem(['stray'], spec)).toBe('unexpected argument stray');
    expect(flagProblem(['stray'], { positionals: true })).toBeNull();
  });

  it('accepts a `check` tool\'s --check only on its own', () => {
    const spec = { check: true, values: ['--sheet'] };
    expect(flagProblem(['--check'], spec)).toBeNull();
    expect(flagProblem(['--sheet', 'out'], spec)).toBeNull();
    expect(flagProblem(['--check', '--sheet', 'out'], spec)).toBe('--check takes no other arguments');
  });

  it.each(['--sheet', '--studies'])('refuses C9 --check with %s before writing PNGs', flag => {
    const result = readOnly('tools/spritegen/buildC9Boss.ts', '--check', flag, 'out');
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('--check takes no other arguments');
  });

  it('accepts --flag=value only for flags listed as inline', () => {
    const spec = { flags: ['--build'], values: ['--only'], optional: ['--preview'], inline: ['--group'] };
    expect(flagProblem(['--group=a=b', '--build'], spec)).toBeNull();
    expect(flagProblem(['--group=a', '--only=b'], spec)).toBe('write --only <value>, not --only=b');
    expect(flagProblem(['--preview=b'], spec)).toBe('write --preview <value>, not --preview=b');
    expect(flagProblem(['--only='], spec)).toBe('write --only <value>, not --only=');
    for (const args of [['--group', 'a'], ['--group='], ['--group']]) expect(flagProblem(args, spec)).toBe('--group needs a value: write --group=<value>');
    expect(flagProblem(['--build=1'], spec)).toBe('unknown flag --build=1');
    expect(flagProblem(['--group=a'], { inline: ['--group'], values: ['--group'] })).toBeNull();
  });

  it('refuses the flag form a tool does not read, before writing anything', () => {
    for (const [tool, ...args] of [
      ['tools/spritegen/buildC5Boss.ts', '--studies=/tmp/x'],
      ['tools/spritegen/buildCoreS5Boss.ts', '--sheet=/tmp/x'],
      ['tools/uiart/build_r2_presentation.mjs', '--check', '--only', 'bezels'],
    ] as const) {
      const result = readOnly(tool, ...args);
      expect(result.status, `${tool}: ${result.stderr}`).toBe(2);
      expect(result.stderr).toContain('write --');
    }
    const only = readOnly('tools/uiart/build_r2_presentation.mjs', '--check', '--only=bezels');
    expect(only.status, only.stderr).toBe(0);
  }, 60_000);

  it('refuses an unsupported --check before writing anything', () => {
    const tools = [
      'tools/artgen/pixellab_w1a_core_s1.mjs', 'tools/artgen/build_app_icons.mjs', 'tools/artgen/stages/classic_s6_landmarks.mjs',
      'tools/pixelmask/v7-planes-jets/capture-coop.mjs', 'tools/pixelmask/compile-c-small.mjs',
      'tools/spritegen/sheetCFort.ts', 'tools/spritegen/sheetCRail.ts', 'tools/spritegen/sheetCSeaAir.ts',
      'tools/spritegen/units/bossC1/preview.ts', 'tools/spritegen/units/bossC1/studies.ts',
    ];
    for (const tool of tools) {
      const result = readOnly(tool, '--check');
      expect(result.status, `${tool}: ${result.stderr}`).toBe(2);
      expect(result.stderr).toContain('--check is not supported');
    }
  }, 60_000);

  it('refuses unknown flags in every sprite builder', () => {
    const builders = readdirSync('tools/spritegen').filter((f) => /^build.*\.ts$/.test(f));
    expect(builders.length).toBeGreaterThan(30);
    for (const tool of builders) expect(readOnly(`tools/spritegen/${tool}`, '--chekc').status, tool).toBe(2);
  }, 60_000);

  it('imports generators without running them', () => {
    const urls = ['spritegen/buildS2Air.ts', 'spritegen/buildC8Boss.ts', 'pixelmask/compile-s2-small.mjs', 'pixelmask/compile-v7-planes-props.mjs',
      'uiart/build_ui_art.mjs', 'uiart/build_title_art.mjs', 'uiart/build_overhaul_icons.mjs', 'tilegen/stage/build.mjs', 'gfx/sheet.mjs', 'gfx/compare.mjs',
      'artgen/stages/classic_s6_landmarks.mjs', 'artgen/build_app_icons.mjs']
      .map((f) => new URL(`../../tools/${f}`, import.meta.url).href);
    const result = readOnly('--input-type=module', '-e', `for (const u of ${JSON.stringify(urls)}) await import(u);`);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('');
  }, 60_000);

  it('rejects stage names that are not plain identifiers', () => {
    for (const stage of ['../../../tmp/evil', 'configs/classic_s2', '', 'Classic_S2']) {
      const result = readOnly('tools/tilegen/stage/build.mjs', stage);
      expect(result.status, stage).toBe(2);
      expect(result.stderr).toContain('invalid stage');
    }
  }, 30_000);
});

describe('spritegen packSheet', () => {
  const item = (w: number, h: number) => ({
    frame: { w, h, rgba: new Uint8Array(w * h * 4).fill(255), mat: new Int16Array(w * h), tone: new Int8Array(w * h) },
  });
  const items = [item(4, 2), item(4, 5), item(4, 5), item(4, 3)];
  const at = (placed: readonly { x: number; y: number }[]) => placed.map((p) => [p.x, p.y]);

  it('packs tallest first with a 1 px gutter and reports input order', () => {
    const { png, placed, height } = packSheet(items, { width: 9 });
    expect(at(placed)).toEqual([[5, 6], [0, 0], [5, 0], [0, 6]]);
    expect(height).toBe(9);
    expect(decodePng(Buffer.from(png))).toMatchObject({ width: 9, height: 9 });
  });

  it('keeps input order without sorting and starts each non-empty group on a fresh shelf', () => {
    expect(at(packSheet(items, { width: 9, sort: 'none' }).placed)).toEqual([[0, 0], [5, 0], [0, 6], [5, 6]]);
    const groups = [[], [items[1]!], items.filter((it) => it !== items[1])];
    expect(at(packSheet(items, { width: 100, groups }).placed)).toEqual([[10, 6], [0, 0], [0, 6], [5, 6]]);
    expect(() => packSheet(items, { groups: [[items[0]!]] })).toThrow('do not cover');
  });
});
