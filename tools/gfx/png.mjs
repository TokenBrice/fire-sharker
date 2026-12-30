// Minimal PNG codec (8-bit RGB/RGBA/gray, non-interlaced) on node:zlib, plus small raster helpers.
// Images are { width, height, data: Uint8Array } with data always RGBA.
import { deflateSync, inflateSync, crc32 } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };
/** Far above any sheet or capture here (8192x8192 RGBA), but small enough to refuse a hostile header. */
const MAX_RAW_BYTES = 8192 * (8192 * 4 + 1);
const STRICT_ALLOWED_CHUNKS = new Set(['IHDR', 'IDAT', 'IEND']);

export function decodePng(buf, opts = {}) {
  const strict = Boolean(opts.strict);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let off = 8, width = 0, height = 0, ctype = 0, sawIhdr = false, sawIend = false;
  const idat = [];
  while (off < buf.length) {
    if (off + 12 > buf.length) throw new Error('truncated PNG chunk header');
    const len = buf.readUInt32BE(off), type = buf.toString('latin1', off + 4, off + 8);
    if (off + 12 + len > buf.length) throw new Error(`truncated PNG chunk ${type}`);
    const body = buf.subarray(off + 8, off + 8 + len);
    if (strict) {
      const expectedCrc = buf.readUInt32BE(off + 8 + len);
      const actualCrc = crc32(buf.subarray(off + 4, off + 8 + len)) >>> 0;
      if (actualCrc !== expectedCrc) throw new Error(`PNG CRC mismatch in ${type}`);
      if (!STRICT_ALLOWED_CHUNKS.has(type)) throw new Error(`unexpected PNG ancillary/extra chunk ${type}`);
    }
    if (type === 'IHDR') {
      if (len !== 13) throw new Error('invalid IHDR length');
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); ctype = body[9];
      if (width === 0 || height === 0) throw new Error(`invalid PNG dimensions ${width}x${height}`);
      if (body[8] !== 8 || body[12] !== 0 || !(ctype in CHANNELS)) throw new Error('unsupported PNG (need 8-bit, non-interlaced, gray/RGB/RGBA)');
      sawIhdr = true;
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') { sawIend = true; off += 12 + len; break; }
    off += 12 + len;
  }
  if (!sawIhdr || !sawIend) throw new Error('incomplete PNG (missing IHDR or IEND)');
  if (strict && off !== buf.length) throw new Error('trailing bytes after IEND');
  const bpp = CHANNELS[ctype], stride = width * bpp;
  const rawLength = (stride + 1) * height;
  if (rawLength > MAX_RAW_BYTES) throw new Error(`PNG too large (${width}x${height})`);
  // The header fixes the size, so a longer stream is corrupt or a decompression bomb.
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: rawLength });
  if (raw.length !== rawLength) throw new Error(`invalid PNG scanline length (${raw.length} !== ${rawLength})`);
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    if (f > 4) throw new Error(`invalid PNG filter byte ${f} at row ${y}`);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[dst + i - bpp] : 0, b = y ? px[dst - stride + i] : 0, c = y && i >= bpp ? px[dst - stride + i - bpp] : 0;
      let p = 0;
      if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f === 1) p = a; else if (f === 2) p = b;
      px[dst + i] = (raw[src + i] + p) & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, n = width * height; i < n; i++) {
    const s = i * bpp, d = i * 4;
    if (bpp >= 3) { data[d] = px[s]; data[d + 1] = px[s + 1]; data[d + 2] = px[s + 2]; data[d + 3] = bpp === 4 ? px[s + 3] : 255; }
    else { data[d] = data[d + 1] = data[d + 2] = px[s]; data[d + 3] = bpp === 2 ? px[s + 1] : 255; }
  }
  return { width, height, data };
}

/** Different zlib versions can encode the same RGBA pixels differently. */
export function pngPixelsEqual(bufA, bufB) {
  if (Buffer.compare(bufA, bufB) === 0) return { equal: true };
  try {
    const a = decodePng(bufA, { strict: true }), b = decodePng(bufB, { strict: true });
    if (a.width !== b.width || a.height !== b.height) {
      return {
        equal: false, reason: `dimensions differ (${a.width}x${a.height} vs ${b.width}x${b.height})`,
        widthA: a.width, heightA: a.height, widthB: b.width, heightB: b.height,
      };
    }
    let diffBytes = 0;
    for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) diffBytes++;
    return diffBytes ? { equal: false, reason: `${diffBytes} RGBA bytes differ`, diffBytes } : { equal: true };
  } catch (err) {
    return { equal: false, reason: err.message };
  }
}

/** Check the committed file's digest, then ignore only its value (not a missing field). */
export function manifestMatchesWithoutImageSha(diskJsonStr, rebuiltJsonStr, diskPngBuf) {
  try {
    const disk = JSON.parse(diskJsonStr);
    const rebuilt = JSON.parse(rebuiltJsonStr);
    if (Object.hasOwn(disk, 'imageSha256')) {
      if (disk.imageSha256 !== createHash('sha256').update(diskPngBuf).digest('hex')) {
        return { equal: false, reason: 'imageSha256 does not match the committed PNG' };
      }
      if (Object.hasOwn(rebuilt, 'imageSha256')) rebuilt.imageSha256 = disk.imageSha256;
    }
    return isDeepStrictEqual(disk, rebuilt) ? { equal: true } : { equal: false, reason: 'manifest fields differ' };
  } catch (err) {
    return { equal: false, reason: err.message };
  }
}

/**
 * Verify a committed sheet and manifest against a rebuild: pixels must match, the committed digest must cover the
 * committed PNG, and apart from the digest value the manifest text must be identical. Throws on the first mismatch.
 */
export function checkSpriteSheet(pack, diskPng, rebuiltPng, diskManifest, rebuiltManifest, image = 'sheet.png') {
  const pixels = pngPixelsEqual(diskPng, rebuiltPng);
  if (!pixels.equal) throw new Error(`${pack}/${image}: ${pixels.reason}`);
  const manifest = manifestMatchesWithoutImageSha(diskManifest, rebuiltManifest, diskPng);
  if (!manifest.equal) throw new Error(`${pack}/manifest.json: ${manifest.reason}`);
  const withoutSha = (text) => String(text).replace(/("imageSha256":\s*")[0-9a-f]{64}"/, '$1"');
  if (withoutSha(diskManifest) !== withoutSha(rebuiltManifest)) throw new Error(`${pack}/manifest.json: JSON text differs`);
}

function chunk(type, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); Buffer.from(body).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
}

export function encodePng({ width, height, data }) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export const readPng = (path) => decodePng(readFileSync(path));
export function writePng(path, img) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, encodePng(img)); }

/** Nearest-neighbour sample (pixel-centre) of `box` {x,y,w,h} of `img` to `outW x outH`. */
export function resampleNearest(img, outW, outH, box = { x: 0, y: 0, w: img.width, h: img.height }) {
  const data = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(img.height - 1, box.y + Math.floor(((y + 0.5) * box.h) / outH));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(img.width - 1, box.x + Math.floor(((x + 0.5) * box.w) / outW));
      data.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * outW + x) * 4);
    }
  }
  return { width: outW, height: outH, data };
}

export const scaleNearest = (img, k) => resampleNearest(img, img.width * k, img.height * k);
