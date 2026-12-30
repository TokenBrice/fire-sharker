import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { checkFrame, computeMetrics, frameTag, manifestProblems, type RgbaImage } from '../../tools/gfx/metrics.mjs';
import { decodePng, encodePng, resampleNearest } from '../../tools/gfx/png.mjs';

/** Build a w×h image from a per-pixel colour function. */
function image(w: number, h: number, px: (x: number, y: number) => readonly [number, number, number]): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...px(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}
const BLACK = [0, 0, 0] as const;
const WHITE = [255, 255, 255] as const;

describe('gfx metrics maths', () => {
  it('flat mid-grey: no saturation, no spread, one colour', () => {
    const m = computeMetrics(image(54, 72, () => [128, 128, 128]), { block: 18 });
    expect(m.meanS).toBe(0);
    expect(m.p05V).toBeCloseTo(128 / 255, 6);
    expect(m.p95V).toBeCloseTo(128 / 255, 6);
    expect(m.fracV60).toBe(0);
    expect(m.uniqueColors).toBe(1);
    expect(m.colors95).toBe(1);
    expect(m.macroV).toBe(0);
    expect(m.microV).toBe(0);
  });

  it('counts a pixel as bright from 154 up, compared as an integer', () => {
    const bright = (v: number) => computeMetrics(image(18, 18, () => [v, v, v]), { block: 18 }).fracV60;
    expect(bright(153)).toBe(0);
    expect(bright(154)).toBe(1);
  });

  it('18 px black/white blocks are pure macro contrast', () => {
    const m = computeMetrics(image(54, 72, (x, y) => (((x / 18) | 0) + ((y / 18) | 0)) % 2 === 0 ? BLACK : WHITE), { block: 18 });
    expect(m.macroV).toBeCloseTo(0.5, 6);
    expect(m.microV).toBeCloseTo(0, 6);
    expect(m.ratio).toBeGreaterThan(1e5);
    expect(m.fracV60).toBeCloseTo(0.5, 6);
    expect(m.colors95).toBe(2);
    expect(m.uniqueColors).toBe(2);
    expect(m.p05V).toBe(0);
    expect(m.p95V).toBe(1);
  });

  it('1 px checkerboard is pure micro texture', () => {
    const m = computeMetrics(image(54, 72, (x, y) => ((x + y) & 1 ? WHITE : BLACK)), { block: 18 });
    expect(m.macroV).toBeCloseTo(0, 6);
    expect(m.microV).toBeCloseTo(0.5, 6);
    expect(m.ratio).toBeLessThan(1e-3);
  });

  it('saturation and chroma: pure red/blue blocks', () => {
    const m = computeMetrics(image(36, 36, (x) => (x < 18 ? [255, 0, 0] : [0, 0, 255])), { block: 18 });
    expect(m.meanS).toBe(1);
    expect(m.p90S).toBe(1);
    expect(m.macroV).toBe(0); // same value, different hue
    expect(m.macroChroma).toBeGreaterThan(0.5);
  });

  it('3-bit quantisation merges near colours; raw unique count does not', () => {
    const m = computeMetrics(image(36, 36, (x) => [100 + (x % 4), 100, 100]), { block: 18 });
    expect(m.uniqueColors).toBe(4);
    expect(m.colors95).toBe(1);
  });

  it('colours-for-95% counts the dominant bins only', () => {
    // 97 px base colour, 3 px of 3 rare colours (3%): 95% is reached by the base colour alone.
    const m = computeMetrics(image(10, 10, (x, y) => (y === 9 && x < 3 ? [x ? 255 : 0, x === 2 ? 255 : 0, 0] : [10, 10, 10])), { block: 5 });
    expect(m.colors95).toBe(1);
    expect(m.uniqueColors).toBe(4);
  });

  it('sprite-mask hook drops masked pixels from the per-pixel stats', () => {
    const img = image(36, 36, (x) => (x < 18 ? WHITE : BLACK));
    const mask = new Uint8Array(36 * 36);
    for (let y = 0; y < 36; y++) for (let x = 18; x < 36; x++) mask[y * 36 + x] = 1; // hide the black half
    expect(computeMetrics(img, { block: 18 }).fracV60).toBeCloseTo(0.5, 6);
    expect(computeMetrics(img, { block: 18, mask }).fracV60).toBe(1);
  });

  it('nearest resample recovers an integer-upscaled image and PNG round-trips', () => {
    const small = image(6, 4, (x, y) => [x * 40, y * 60, 7]);
    const big = resampleNearest(small, 18, 12);
    expect(Array.from(resampleNearest(big, 6, 4).data)).toEqual(Array.from(small.data));
    const back = decodePng(encodePng(big));
    expect(back.width).toBe(18);
    expect(Array.from(back.data)).toEqual(Array.from(big.data));
  });
});

describe('gfx --assert checks (plan §3.3 tests 1-4)', () => {
  const good = { meanS: 0.6, p90S: 0.9, p05V: 0.05, p95V: 0.85, fracV60: 0.3, colors95: 24, uniqueColors: 300, macroV: 0.22, microV: 0.1, ratio: 2, macroChroma: 0.2 };

  it('tags frames from their file names', () => {
    expect(frameTag('classic-s6-mid').type).toBe('mixed-land');
    expect(frameTag('classic-s3-start').type).toBe('open-sea');
    expect(frameTag('classic-s2-mid').type).toBe('open-sea');
    expect(frameTag('classic-s2-boss').type).toBe('skip');
    expect(frameTag('unknown-frame').type).toBe('skip');
  });

  it.each([
    { names: [], status: 1 },
    { names: ['unknown-canvas', 'classic-s2-boss-canvas'], status: 1 },
    { names: ['classic-s2-boss-canvas', 'classic-s3-start-canvas'], status: 0 },
  ])('returns exit status $status for $names', ({ names, status }) => {
    const dir = mkdtempSync(join(tmpdir(), 'gfx-metrics-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const red = encodePng(image(1, 1, () => [255, 0, 0]));
    for (const name of names) writeFileSync(join(dir, `${name}.png`), red);
    const result = spawnSync(process.execPath, ['tools/gfx/metrics.mjs', dir, '--assert'], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(status);
    if (status === 1) expect(result.stderr).toContain('no applicable tagged frames found');
  });

  it('exits 2 without input, on an unknown flag and on a flag without its value', () => {
    for (const args of [[], ['--assert'], ['--ref', '.', '--assert'], ['.', '--asert'], ['.', '--json']]) {
      expect(spawnSync(process.execPath, ['tools/gfx/metrics.mjs', ...args], { encoding: 'utf8' }).status, args.join(' ')).toBe(2);
    }
  });

  it('refuses --match=value instead of dropping --assert', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfx-inline-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'core-s2-mid-canvas.png'), encodePng(image(1, 1, () => WHITE)));
    const run = (...args: string[]) => spawnSync(process.execPath,
      ['--no-warnings', '--permission', '--allow-fs-read=*', 'tools/gfx/metrics.mjs', dir, ...args], { encoding: 'utf8' });
    const inline = run('--match=mid-canvas', '--assert');
    expect(inline.status, inline.stderr).toBe(2);
    expect(inline.stderr).toContain('write --match <value>');
    expect(run('--match', 'mid-canvas', '--assert').status).toBe(1);
  });

  it('manifestProblems reports nothing for a directory without a manifest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfx-problems-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    expect(manifestProblems([join(dir, 'a-canvas.png')], [dir], () => true)).toEqual([]);
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ frames: [{ name: 'b', files: ['b-canvas.png'] }] }));
    expect(manifestProblems([join(dir, 'a-canvas.png')], [dir], () => true)).toHaveLength(2);
  });

  it('--assert holds a captured directory to its manifest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gfx-manifest-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const red = encodePng(image(1, 1, () => [255, 0, 0]));
    const save = (name: string) => writeFileSync(join(dir, `${name}.png`), red);
    const run = (manifest: object) => {
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      return spawnSync(process.execPath, ['tools/gfx/metrics.mjs', dir, '--assert'], { encoding: 'utf8' });
    };
    const frame = { name: 'classic-s3-start', files: ['classic-s3-start-page.png', 'classic-s3-start-canvas.png', 'classic-s3-start-film-00-canvas.png'] };
    save('classic-s3-start-canvas');
    save('classic-s3-start-film-00-canvas');
    expect(run({ frames: [frame], failures: [] }).status).toBe(0);
    expect(run({ frames: [{ name: 'classic-s3-start' }], failures: [] }).stderr).toContain('film-00-canvas.png is not in');

    const failed = run({ frames: [frame], failures: ['classic-s3 mid: boom'] });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('records a capture failure: classic-s3 mid: boom');

    const missing = run({ frames: [{ ...frame, files: [...frame.files, 'classic-s3-start-film-01-canvas.png'] }], failures: [] });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('is listed in the manifest but missing');

    save('classic-s3-late-canvas');
    const stale = run({ frames: [frame], failures: [] });
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('classic-s3-late-canvas.png is not in');
  });

  it('passes a Fire-Shark-like land frame and fails the grey-clamped baseline look', () => {
    expect(checkFrame({ ...good, meanS: 0.6499 }, { type: 'open-sea' })).toEqual(['T1 sea S 0.6499 < 0.65']);
    expect(checkFrame(good, { type: 'mixed-land', bright: true })).toEqual([]);
    const dull = { ...good, meanS: 0.33, p05V: 0.18, p95V: 0.47, fracV60: 0.03, macroV: 0.07, ratio: 0.76, uniqueColors: 10000 };
    expect(checkFrame(dull, { type: 'mixed-land', bright: true }).map((f) => f.slice(0, 2))).toEqual(['T4', 'T1', 'T1', 'T1', 'T2', 'T3', 'T3']);
    expect(checkFrame(dull, { type: 'mixed-land', industrial: true }).some((f) => f.startsWith('T2'))).toBe(false);
  });

  it('open sea is judged on water saturation instead of the land rules', () => {
    expect(checkFrame({ ...good, meanS: 0.84, p95V: 0.5, macroV: 0.04, ratio: 0.4 }, { type: 'open-sea' })).toEqual([]);
    expect(checkFrame({ ...good, meanS: 0.39 }, { type: 'open-sea' })).toHaveLength(1);
  });
});

describe('terrain and combat measurement', () => {
  it('drops a whole occupied block from value and chroma but only the masked pixel from colour counts', () => {
    const img = image(36, 18, (x) => x < 18 ? [255, 0, 0] : BLACK);
    const mask = new Uint8Array(36 * 18);
    mask[17] = 1;
    const m = computeMetrics(img, { block: 18, mask });
    expect(m.macroV).toBe(0);
    expect(m.macroChroma).toBe(0);
    expect(m.fracV60).toBeCloseTo(323 / 647);
    mask[18] = 1;
    expect(() => computeMetrics(img, { block: 18, mask })).toThrow('no unoccupied blocks');
    expect(() => computeMetrics(img, { mask: mask.fill(1) })).toThrow('no unmasked pixels');
  });

  function fixture() {
    const dir = mkdtempSync(join(tmpdir(), 'gfx-paired-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const save = (scope: string, img: RgbaImage) => writeFileSync(join(dir, `core-s2-mid-${scope}.png`), encodePng(img));
    const json = join(dir, 'metrics.json');
    const run = (...flags: string[]) => spawnSync(process.execPath,
      ['tools/gfx/metrics.mjs', dir, '--json', json, '--assert', ...flags], { encoding: 'utf8' });
    return { save, run, rows: () => JSON.parse(readFileSync(json, 'utf8')) };
  }

  it('keeps composite failures visible and labels terrain checks separately, including fully occupied frames', () => {
    const { save, run, rows } = fixture();
    save('canvas', image(1, 1, () => WHITE));
    expect(run('--paired').status).toBe(1);
    expect(run('--terrain-only').status).toBe(1);
    save('terrain', image(1, 1, () => [255, 0, 0]));
    expect(run().status).toBe(1);
    expect(rows()).toMatchObject([{ scope: 'composite' }]);
    expect(run('--terrain-only').status).toBe(0);
    expect(rows()).toMatchObject([{ scope: 'terrain' }]);
    const pair = run('--paired', '--summary');
    expect(pair.status).toBe(1);
    expect(pair.stderr).toContain('[composite, open-sea]: T1 sea S');
    expect(pair.stdout).toContain('clear blocks');
    expect(rows()).toMatchObject([
      { scope: 'composite', combat: { changedFraction: 1, meanAbsDeltaV: 0, clearBlocks: 0, background: null } },
      { scope: 'terrain' },
    ]);
  });

  it('still fails a composite exceeding 512 rendered colours when the terrain passes', () => {
    const { save, run } = fixture();
    save('terrain', image(1, 1, () => [255, 0, 0]));
    save('canvas', image(270, 360, (x, y) => [255, x % 32, y % 32]));
    const result = run('--paired');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[composite, open-sea]: T4 unique colours 1024 > 512');
    expect(result.stderr).not.toContain('[terrain,');
    expect(run('--paired', '--lit').status).toBe(0);
  });

  it('reports changed-pixel value contrast and skips even partially occluded texture blocks', () => {
    const { save, run, rows } = fixture();
    save('terrain', image(270, 360, () => [255, 0, 0]));
    save('canvas', image(270, 360, (x, y) => x + y === 0 ? BLACK : [255, 0, 0]));
    expect(run('--paired').status).toBe(0);
    expect(rows()[0].combat).toEqual({
      changedFraction: 1 / (270 * 360), meanAbsDeltaV: 1, clearBlocks: 299, background: { macroV: 0, microV: 0 },
    });
  });
});

describe('sheet and compare command lines', () => {
  it('compare refuses paths in --pairs and unknown flags', () => {
    const run = (...args: string[]) => spawnSync(process.execPath, ['tools/gfx/compare.mjs', '--ours', '.', '--ref', '.', ...args], { encoding: 'utf8' });
    for (const pairs of ['../x', '../x:y', 'x:../y', 'a/b:c', 'x']) expect(run('--pairs', pairs).status, pairs).toBe(2);
    expect(run('--pairs', '../x:y').stderr).toContain('invalid --pairs entry');
    expect(run('--piars', 'a:b').status).toBe(2);
    expect(run('--title=x').stderr).toContain('write --title <value>');
  });

  it('sheet slices a committed pack without loading Vite and validates --bg', () => {
    const out = mkdtempSync(join(tmpdir(), 'gfx-sheet-'));
    onTestFinished(() => rmSync(out, { recursive: true, force: true }));
    const noVite = `data:text/javascript,${encodeURIComponent(
      "import { registerHooks } from 'node:module'; registerHooks({ resolve(s, c, next) { if (s === 'vite') throw new Error('vite was imported'); return next(s, c); } });",
    )}`;
    const run = (...args: string[]) => spawnSync(process.execPath, ['--import', noVite, 'tools/gfx/sheet.mjs', ...args, '--out', out], { encoding: 'utf8' });
    const packed = run('v8s_pickup_power_', '--pack', 's2-small', '--bg', '#102030');
    expect(packed.status, packed.stderr).toBe(0);
    expect([...decodePng(readFileSync(join(out, 'sheet-1x.png'))).data.subarray(0, 4)]).toEqual([0x10, 0x20, 0x30, 255]);
    expect(run('v8s_pickup_power_', '--core').stderr).toContain('vite was imported');
    for (const bg of ['red', '#12345', '#1234567', '123456']) expect(run('v8s_pickup_power_', '--pack', 's2-small', '--bg', bg).status, bg).toBe(2);
  });
});
