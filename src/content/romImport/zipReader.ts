// Fire Sharker v0.6 — Pure-TypeScript ZIP reader + RFC 1951 DEFLATE inflater for clean-room
// local ROM import.
//
// Zero DOM, zero Node `fs`, zero external packages, zero `Math.*`: walks the End of Central
// Directory record, picks the ROM entry (`.md` / `.bin` / `.gen` / `.smd`, preferring
// >= 512 KiB payloads) and decodes STORED (method 0) or DEFLATE (method 8) data with a
// canonical-Huffman inflater. `.smd` 512-byte interleaved dumps are restored to raw `.md` layout.
// Encrypted entries, oversized declarations, zip bombs, and truncated streams are rejected hard.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ENCRYPTED_FLAG = 0x0001;
const ROM_EXTENSIONS: readonly string[] = ['.md', '.bin', '.gen', '.smd'];
const SMD_HEADER_BYTES = 512;
const SMD_BLOCK_BYTES = 16384;

/** Payload size that marks an entry as a full 512 KiB Mega Drive ROM. */
export const PREFERRED_ROM_BYTES = 524_288;
/** Hard cap on any ROM entry's declared or inflated payload (8 MiB), stopping zip bombs. */
export const MAX_ROM_UNCOMPRESSED_BYTES = 8 * 1024 * 1024;

export interface ExtractedRom {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

interface CentralEntry {
  readonly flags: number;
  readonly methodName: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
  readonly name: string;
}

function u8(bytes: Uint8Array, offset: number): number {
  return offset < bytes.length ? bytes[offset]! : 0;
}

function u16le(bytes: Uint8Array, offset: number): number {
  return u8(bytes, offset) | (u8(bytes, offset + 1) << 8);
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (u8(bytes, offset) | (u8(bytes, offset + 1) << 8) | (u8(bytes, offset + 2) << 16) | (u8(bytes, offset + 3) << 24)) >>> 0;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Restores a Super Magic Drive dump (512-byte header + odd/even interleaved 16 KiB blocks). */
function deinterleaveSmd(bytes: Uint8Array): Uint8Array {
  if (bytes.length < SMD_HEADER_BYTES || bytes.length % SMD_BLOCK_BYTES !== SMD_HEADER_BYTES) return bytes;
  if (u8(bytes, 8) !== 0xaa || u8(bytes, 9) !== 0xbb) return bytes;
  const out = new Uint8Array(bytes.length - SMD_HEADER_BYTES);
  const halfBlock = SMD_BLOCK_BYTES >> 1;
  for (let block = 0; block * SMD_BLOCK_BYTES < out.length; block++) {
    const src = SMD_HEADER_BYTES + block * SMD_BLOCK_BYTES;
    const dst = block * SMD_BLOCK_BYTES;
    for (let i = 0; i < halfBlock; i++) {
      // Hardware (Genesis Plus GX / MAME) SMD convention: the first 8 KiB of every 16 KiB block
      // holds the ODD bytes and the second 8 KiB the EVEN bytes of the de-interleaved image.
      out[dst + i * 2 + 1] = u8(bytes, src + i);
      out[dst + i * 2] = u8(bytes, src + halfBlock + i);
    }
  }
  return out;
}

function findCentralDirectory(bytes: Uint8Array): { readonly offset: number; readonly entries: number } {
  const minOffset = bytes.length >= 65_557 ? bytes.length - 65_557 : 0;
  for (let offset = bytes.length - 22; offset >= minOffset; offset--) {
    if (u32le(bytes, offset) !== EOCD_SIGNATURE) continue;
    return { offset: u32le(bytes, offset + 16), entries: u16le(bytes, offset + 10) };
  }
  throw new Error('ROM zip: end of central directory record not found');
}

function readCentralEntry(bytes: Uint8Array, offset: number): { readonly entry: CentralEntry; readonly next: number } {
  if (u32le(bytes, offset) !== CENTRAL_SIGNATURE) throw new Error('ROM zip: corrupt central directory entry');
  const nameLength = u16le(bytes, offset + 28);
  const extraLength = u16le(bytes, offset + 30);
  const commentLength = u16le(bytes, offset + 32);
  let name = '';
  for (let i = 0; i < nameLength; i++) name += String.fromCharCode(u8(bytes, offset + 46 + i));
  return {
    entry: {
      flags: u16le(bytes, offset + 8),
      methodName: u16le(bytes, offset + 10),
      compressedSize: u32le(bytes, offset + 20),
      uncompressedSize: u32le(bytes, offset + 24),
      localHeaderOffset: u32le(bytes, offset + 42),
      name,
    },
    next: offset + 46 + nameLength + extraLength + commentLength,
  };
}

function pickRomEntry(bytes: Uint8Array, offset: number, count: number): CentralEntry {
  const candidates: CentralEntry[] = [];
  let cursor = offset;
  for (let i = 0; i < count; i++) {
    const read = readCentralEntry(bytes, cursor);
    cursor = read.next;
    const lower = read.entry.name.toLowerCase();
    if (ROM_EXTENSIONS.some((ext) => lower.endsWith(ext))) candidates.push(read.entry);
  }
  const chosen = candidates.find((c) => c.uncompressedSize >= PREFERRED_ROM_BYTES) ?? candidates[0];
  if (!chosen) throw new Error('ROM zip: no .md / .bin / .gen / .smd entry found');
  if ((chosen.flags & ENCRYPTED_FLAG) !== 0) {
    throw new Error(`ROM zip: entry '${chosen.name}' is encrypted; password-protected archives are not supported`);
  }
  if (chosen.uncompressedSize === 0) {
    throw new Error(`ROM zip: entry '${chosen.name}' declares an empty payload`);
  }
  if (chosen.uncompressedSize > MAX_ROM_UNCOMPRESSED_BYTES) {
    throw new Error(
      `ROM zip: entry '${chosen.name}' declares ${chosen.uncompressedSize} bytes, above the ${MAX_ROM_UNCOMPRESSED_BYTES}-byte safety limit`,
    );
  }
  return chosen;
}

function entryPayload(bytes: Uint8Array, entry: CentralEntry): Uint8Array {
  const header = entry.localHeaderOffset;
  if (u32le(bytes, header) !== LOCAL_SIGNATURE) throw new Error('ROM zip: corrupt local file header');
  const start = header + 30 + u16le(bytes, header + 26) + u16le(bytes, header + 28);
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new Error('ROM zip: truncated entry payload');
  return bytes.subarray(start, end);
}

// ---------------------------------------------------------------------------
// RFC 1951 DEFLATE
// ---------------------------------------------------------------------------

const MAX_CODE_BITS = 15;
const LENGTH_BASE: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE: readonly number[] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA: readonly number[] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER: readonly number[] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Canonical Huffman table: `count[len]` codes of each length, then symbols sorted by length. */
interface HuffmanTable {
  readonly count: Uint16Array;
  readonly symbol: Uint16Array;
}

class BitReader {
  private readonly src: Uint8Array;
  private position: number = 0;
  private buffer: number = 0;
  private bits: number = 0;

  constructor(src: Uint8Array) {
    this.src = src;
  }

  private nextByte(): number {
    if (this.position >= this.src.length) throw new Error('DEFLATE: truncated stream (read past end of input)');
    return this.src[this.position++]!;
  }

  read(count: number): number {
    while (this.bits < count) {
      this.buffer |= this.nextByte() << this.bits;
      this.bits += 8;
    }
    const value = this.buffer & ((1 << count) - 1);
    this.buffer >>>= count;
    this.bits -= count;
    return value;
  }

  alignToByte(): void {
    this.buffer = 0;
    this.bits = 0;
  }

  readByte(): number {
    return this.nextByte();
  }
}

function buildHuffman(lengths: Uint8Array, count: number): HuffmanTable {
  const counts = new Uint16Array(MAX_CODE_BITS + 1);
  for (let i = 0; i < count; i++) {
    const len = lengths[i]!;
    counts[len] = counts[len]! + 1;
  }
  let remaining = 1;
  for (let len = 1; len <= MAX_CODE_BITS; len++) {
    remaining <<= 1;
    remaining -= counts[len]!;
    if (remaining < 0) throw new Error('DEFLATE: over-subscribed Huffman code');
  }
  const offsets = new Uint16Array(MAX_CODE_BITS + 2);
  for (let len = 1; len <= MAX_CODE_BITS; len++) offsets[len + 1] = offsets[len]! + counts[len]!;
  const symbol = new Uint16Array(count);
  for (let i = 0; i < count; i++) {
    const len = lengths[i]!;
    if (len !== 0) {
      symbol[offsets[len]!] = i;
      offsets[len] = offsets[len]! + 1;
    }
  }
  return { count: counts, symbol };
}

function decodeSymbol(reader: BitReader, table: HuffmanTable): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len <= MAX_CODE_BITS; len++) {
    code |= reader.read(1);
    const count = table.count[len]!;
    if (code - count < first) return table.symbol[index + (code - first)]!;
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error('DEFLATE: invalid Huffman code');
}

interface HuffmanPair {
  readonly lit: HuffmanTable;
  readonly dist: HuffmanTable;
}

let fixedCache: HuffmanPair | null = null;

function fixedTables(): HuffmanPair {
  const lengths = new Uint8Array(288);
  lengths.fill(8, 0, 144);
  lengths.fill(9, 144, 256);
  lengths.fill(7, 256, 280);
  lengths.fill(8, 280, 288);
  return { lit: buildHuffman(lengths, 288), dist: buildHuffman(new Uint8Array(30).fill(5), 30) };
}

function dynamicTables(reader: BitReader): HuffmanPair {
  const litCount = reader.read(5) + 257;
  const distCount = reader.read(5) + 1;
  const codeLengthCount = reader.read(4) + 4;
  const codeLengthLengths = new Uint8Array(19);
  for (let i = 0; i < codeLengthCount; i++) codeLengthLengths[CODE_LENGTH_ORDER[i]!] = reader.read(3);
  const codeLengthTable = buildHuffman(codeLengthLengths, 19);
  const lengths = new Uint8Array(litCount + distCount);
  let i = 0;
  while (i < lengths.length) {
    const symbol = decodeSymbol(reader, codeLengthTable);
    if (symbol < 16) {
      lengths[i++] = symbol;
      continue;
    }
    let value: number;
    let repeat: number;
    if (symbol === 16) {
      if (i === 0) throw new Error('DEFLATE: repeat code with no previous length');
      value = lengths[i - 1]!;
      repeat = 3 + reader.read(2);
    } else if (symbol === 17) {
      value = 0;
      repeat = 3 + reader.read(3);
    } else {
      value = 0;
      repeat = 11 + reader.read(7);
    }
    if (i + repeat > lengths.length) throw new Error('DEFLATE: code length repeat overflows table');
    while (repeat-- > 0) lengths[i++] = value;
  }
  if (lengths[256] === 0) throw new Error('DEFLATE: missing end-of-block code');
  return { lit: buildHuffman(lengths.subarray(0, litCount), litCount), dist: buildHuffman(lengths.subarray(litCount), distCount) };
}

/**
 * Inflates a raw DEFLATE stream. `expectedSize` is the ZIP-declared `uncompressedSize` (0 = unknown):
 * it caps the output buffer so any expansion past the declaration throws immediately (zip bombs),
 * and a short stream is rejected at end-of-stream.
 */
export function inflateRaw(src: Uint8Array, expectedSize: number): Uint8Array {
  if (expectedSize > MAX_ROM_UNCOMPRESSED_BYTES) {
    throw new Error(`DEFLATE: declared size ${expectedSize} above the ${MAX_ROM_UNCOMPRESSED_BYTES}-byte safety limit`);
  }
  const limit = expectedSize > 0 ? expectedSize : MAX_ROM_UNCOMPRESSED_BYTES;
  const reader = new BitReader(src);
  let out = new Uint8Array(expectedSize > 0 ? expectedSize : 4096);
  let written = 0;
  const reserve = (extra: number): void => {
    if (written + extra > limit) {
      throw new Error(`DEFLATE: output exceeds the declared ${limit}-byte limit (zip bomb)`);
    }
    if (written + extra <= out.length) return;
    const grown = (written + extra) * 2;
    const next = new Uint8Array(grown > limit ? limit : grown);
    next.set(out.subarray(0, written));
    out = next;
  };
  for (;;) {
    const isFinal = reader.read(1);
    const blockType = reader.read(2);
    if (blockType === 0) {
      reader.alignToByte();
      const length = reader.readByte() | (reader.readByte() << 8);
      const inverse = reader.readByte() | (reader.readByte() << 8);
      if ((length ^ inverse) !== 0xffff) throw new Error('DEFLATE: stored block length mismatch');
      reserve(length);
      for (let i = 0; i < length; i++) out[written++] = reader.readByte();
    } else if (blockType === 1 || blockType === 2) {
      const tables = blockType === 1 ? (fixedCache ??= fixedTables()) : dynamicTables(reader);
      for (let symbol = decodeSymbol(reader, tables.lit); symbol !== 256; symbol = decodeSymbol(reader, tables.lit)) {
        if (symbol < 256) {
          reserve(1);
          out[written++] = symbol;
          continue;
        }
        const lengthCode = symbol - 257;
        if (lengthCode >= 29) throw new Error('DEFLATE: invalid length code');
        const length = LENGTH_BASE[lengthCode]! + reader.read(LENGTH_EXTRA[lengthCode]!);
        const distanceCode = decodeSymbol(reader, tables.dist);
        if (distanceCode >= 30) throw new Error('DEFLATE: invalid distance code');
        const distance = DIST_BASE[distanceCode]! + reader.read(DIST_EXTRA[distanceCode]!);
        if (distance > written) throw new Error('DEFLATE: distance reaches before output start');
        reserve(length);
        for (let i = 0; i < length; i++, written++) out[written] = out[written - distance]!;
      }
    } else {
      throw new Error('DEFLATE: reserved block type 3');
    }
    if (isFinal) break;
  }
  if (expectedSize > 0 && written !== expectedSize) {
    throw new Error(`DEFLATE: stream produced ${written} bytes, expected ${expectedSize}`);
  }
  return written === out.length ? out : out.subarray(0, written);
}

// ---------------------------------------------------------------------------

/**
 * Normalizes user-supplied bytes into a raw Mega Drive ROM: a `.zip` archive is unwrapped to its
 * ROM entry, `.smd` interleaved dumps are de-interleaved, and any other payload is returned as-is.
 */
export function extractRomFromBytes(bytes: Uint8Array): ExtractedRom {
  if (!isZip(bytes)) return { bytes: deinterleaveSmd(bytes), fileName: 'rom.md' };
  const directory = findCentralDirectory(bytes);
  const entry = pickRomEntry(bytes, directory.offset, directory.entries);
  const payload = entryPayload(bytes, entry);
  let raw: Uint8Array;
  if (entry.methodName === 0) {
    raw = payload.slice();
  } else if (entry.methodName === 8) {
    raw = inflateRaw(payload, entry.uncompressedSize);
  } else {
    throw new Error(`ROM zip: unsupported compression method ${entry.methodName}`);
  }
  const slash = entry.name.lastIndexOf('/');
  return { bytes: deinterleaveSmd(raw), fileName: slash >= 0 ? entry.name.slice(slash + 1) : entry.name };
}
