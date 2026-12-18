import { createHash } from 'node:crypto';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng } from '../../tools/gfx/png.mjs';

const codec = new URL('../../tools/gfx/png.mjs', import.meta.url).href;
const { pngPixelsEqual, manifestMatchesWithoutImageSha } = await import(/* @vite-ignore */ codec);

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
});
