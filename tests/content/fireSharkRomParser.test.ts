/**
 * Wave 2C-Pre — Clean-room local Fire Shark ROM import: pure-TS ZIP/DEFLATE reader, runtime ROM
 * parser, and IndexedDB campaign store. Every ROM image below is synthesized in memory (no
 * copyrighted bytes in git); the live test only runs when the player's own file is present.
 */
import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  SEMANTIC_TILE_KIND,
  parseFireSharkRom,
  type ParsedFireSharkRom,
} from '../../src/content/romImport/fireSharkRomParser';
import { extractRomFromBytes } from '../../src/content/romImport/zipReader';
import {
  clearClassicRomData,
  hasClassicRomData,
  loadClassicRomData,
  saveClassicRomData,
} from '../../src/storage/romCampaignStore';

const ROM_BYTES = 524_288;
const TILEMAP = 0x0dae0;
const TRIGGERS = 0x04f28;
const SPAWNS = 0x0206e0;
const ENEMIES = 0x05d74;
const MOVE_IDX = 0x0281e0;
const MOVE_SEQ = 0x0287e0;
const LOCAL_ROM = '/home/ahirice/Downloads/Fire Shark (Europe).zip';
const hasLocalRom = existsSync(LOCAL_ROM);

function writeText(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >> 8) & 0xff;
  bytes[offset + 1] = value & 0xff;
}

function buildSyntheticRom(): Uint8Array {
  const rom = new Uint8Array(ROM_BYTES);
  writeText(rom, 0x100, 'SEGA GENESIS    ');
  writeText(rom, 0x120, 'SAME! SAME! SAME!');
  writeText(rom, 0x140, '                FIRE SHARK');
  writeText(rom, 0x180, 'GM T-00000 -00');
  writeU16(rom, 0x18e, 0x1234);
  // Tilemap: 10/5/3/2 column bands per stage, each band on its own stage-specific tile base.
  for (let row = 0; row < 3_839; row++) {
    const base = ((row / 384) | 0) * 12;
    for (let col = 0; col < 20; col++) {
      const band = col < 10 ? 0 : col < 15 ? 1 : col < 18 ? 2 : 3;
      rom[TILEMAP + row * 20 + col] = ((base + band) & 0x7f) | (col >= 10 ? 0x80 : 0);
    }
  }
  for (let t = 0; t < 12; t++) {
    writeU16(rom, TRIGGERS + t * 12, 0xc000);
    writeU16(rom, TRIGGERS + t * 12 + 8, t);
    writeU16(rom, TRIGGERS + t * 12 + 10, t * 640);
  }
  writeU16(rom, TRIGGERS + 12 * 12 + 10, 0x8000);
  // Spawns: a sync marker then 300 spawns per stage; trailing zeros terminate the table.
  let o = SPAWNS;
  for (let s = 0; s < 10; s++) {
    writeU16(rom, o + 2, 0xffff);
    o += 8;
    for (let i = 0; i < 300; i++) {
      writeU16(rom, o, s * 768 + i * 2);
      writeU16(rom, o + 2, i % 2 ? 0xfff0 : i % 40);
      writeU16(rom, o + 4, ((i % 3 === 0 ? 0x40 : 1) << 8) | (i & 0xff));
      writeU16(rom, o + 6, i % 4 === 0 ? 0x800 | (i & 0x1ff) : i % 768);
      o += 8;
    }
  }
  for (let c = 0; c < 70; c++) {
    writeU16(rom, ENEMIES + c * 32, c + 1);
    writeU16(rom, ENEMIES + c * 32 + 2, 0x6000);
    writeU16(rom, ENEMIES + c * 32 + 4, 0x500 + c);
  }
  // Splines: every third slot is empty; the rest fly+fire, then pause, then an explicit end.
  for (let i = 0; i < 768; i++) {
    const seq = MOVE_SEQ + i * 16;
    writeU16(rom, MOVE_IDX + i * 2, i * 16);
    writeU16(rom, seq, (i & 0xff) << 8);
    writeU16(rom, seq + 2, (i & 1 ? 0x80 : 0x10) << 8);
    if (i % 3 === 0) continue;
    rom[seq + 4] = 0x50;
    rom[seq + 5] = 60;
    rom[seq + 6] = 0x85;
    rom[seq + 7] = 0;
    rom[seq + 8] = 0xc0;
  }
  return rom;
}

interface ZipEntrySpec {
  readonly name: string;
  readonly payload: Uint8Array;
  readonly method: number;
  readonly rawSize: number;
}

function buildZip(entries: readonly ZipEntrySpec[]): Uint8Array {
  const parts = entries.map((e) => ({ ...e, name: Buffer.from(e.name, 'ascii') }));
  const centralOff = parts.reduce((sum, e) => sum + 30 + e.name.length + e.payload.length, 0);
  const eocdOff = centralOff + parts.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const zip = Buffer.alloc(eocdOff + 22);
  let local = 0;
  let central = centralOff;
  for (const e of parts) {
    zip.writeUInt32LE(0x04034b50, local);
    zip.writeUInt16LE(20, local + 4);
    zip.writeUInt16LE(e.method, local + 8);
    zip.writeUInt32LE(e.payload.length, local + 18);
    zip.writeUInt32LE(e.rawSize, local + 22);
    zip.writeUInt16LE(e.name.length, local + 26);
    zip.set(e.name, local + 30);
    zip.set(e.payload, local + 30 + e.name.length);
    zip.writeUInt32LE(0x02014b50, central);
    zip.writeUInt16LE(20, central + 4);
    zip.writeUInt16LE(20, central + 6);
    zip.writeUInt16LE(e.method, central + 10);
    zip.writeUInt32LE(e.payload.length, central + 20);
    zip.writeUInt32LE(e.rawSize, central + 24);
    zip.writeUInt16LE(e.name.length, central + 28);
    zip.writeUInt32LE(local, central + 42);
    zip.set(e.name, central + 46);
    local += 30 + e.name.length + e.payload.length;
    central += 46 + e.name.length;
  }
  zip.writeUInt32LE(0x06054b50, eocdOff);
  zip.writeUInt16LE(parts.length, eocdOff + 8);
  zip.writeUInt16LE(parts.length, eocdOff + 10);
  zip.writeUInt32LE(eocdOff - centralOff, eocdOff + 12);
  zip.writeUInt32LE(centralOff, eocdOff + 16);
  return zip;
}

function fingerprint(parsed: ParsedFireSharkRom): string {
  return JSON.stringify([
    parsed.romHash,
    parsed.biomeTriggers,
    parsed.enemyClasses,
    parsed.splines,
    parsed.spawns,
    parsed.stages.map((s) => [s.stageIndex, s.biomeName, s.startRow, s.rowCount, Array.from(s.tiles)]),
  ]);
}

describe('clean-room Fire Shark ROM import', () => {
  it('parses a raw .md image into header, 10 stages, spawns, splines and enemy classes', () => {
    const extracted = extractRomFromBytes(buildSyntheticRom());
    expect(extracted.fileName).toBe('rom.md');
    const parsed = parseFireSharkRom(extracted.bytes);
    expect(parsed.romTitle).toBe('FIRE SHARK');
    expect(parsed.romDomesticTitle).toBe('SAME! SAME! SAME!');
    expect(parsed.romSerial).toBe('GM T-00000 -00');
    expect(parsed.romChecksum).toBe(0x1234);
    expect(parsed.romHash).toMatch(/^[0-9a-f]{8}$/);
    expect(parsed.stages.map((s) => s.rowCount)).toEqual([384, 384, 384, 384, 384, 384, 384, 384, 384, 383]);
    expect(parsed.stages[3]!.biomeName).toBe('Urban Highway');
    expect(parsed.stages[9]!.scrollRowStart).toBe(6912);
    const tiles = parsed.stages[0]!.tiles;
    expect(tiles).toHaveLength(384 * 20);
    expect([tiles[0], tiles[10], tiles[15], tiles[18]]).toEqual([
      SEMANTIC_TILE_KIND.WATER_DEEP,
      SEMANTIC_TILE_KIND.GRASS | 0x80,
      SEMANTIC_TILE_KIND.COAST_SAND | 0x80,
      SEMANTIC_TILE_KIND.WATER_SHALLOW | 0x80,
    ]);
    expect(parsed.biomeTriggers).toHaveLength(12);
    expect(parsed.enemyClasses[5]).toEqual({ enemyClass: 5, hpWord: 6, flagsWord: 0x6000, speedWord: 0x505 });
    expect(parsed.spawns).toHaveLength(3_000);
    expect(parsed.spawns.filter((s) => s.stageIndex === 4)).toHaveLength(300);
    expect(parsed.spawns.some((s) => s.col === -16)).toBe(true);
    const ground = parsed.spawns.find((s) => s.isGround)!;
    expect(ground.pathIndex).toBe(-1);
    expect(ground.groundXRaw).toBe((ground.scrollRow / 2) & 0x1ff);
    const air = parsed.spawns.find((s) => !s.isGround)!;
    expect(air.groundXRaw).toBe(0);
    expect(air.pathIndex).toBeGreaterThanOrEqual(0);
    expect(parsed.splines).toHaveLength(768);
    expect(parsed.splines[1]).toMatchObject({ x0Px: 1, y0Px: -128 });
    expect(parsed.splines[1]!.steps).toEqual([
      { angle1024: 256, durationTicks: 60, fireActive: true, pause: false },
      { angle1024: 80, durationTicks: 8, fireActive: false, pause: true },
    ]);
    expect(parsed.splines[3]!.steps).toHaveLength(0);
  });

  it('reads STORED and DEFLATE zips, preferring the full-size ROM over smaller .md entries', () => {
    const rom = buildSyntheticRom();
    const readme = { name: 'readme.md', payload: Buffer.from('notes'), method: 0, rawSize: 5 };
    const stored = extractRomFromBytes(buildZip([readme, { name: 'roms/Fire Shark.md', payload: rom, method: 0, rawSize: rom.length }]));
    const deflated = extractRomFromBytes(
      buildZip([readme, { name: 'Fire Shark (Europe).md', payload: new Uint8Array(deflateRawSync(rom)), method: 8, rawSize: rom.length }]),
    );
    expect(stored.fileName).toBe('Fire Shark.md');
    expect(deflated.fileName).toBe('Fire Shark (Europe).md');
    expect(deflated.bytes).toEqual(rom);
    expect(fingerprint(parseFireSharkRom(stored.bytes))).toBe(fingerprint(parseFireSharkRom(rom)));
    expect(fingerprint(parseFireSharkRom(deflated.bytes))).toBe(fingerprint(parseFireSharkRom(rom)));
  });

  it('de-interleaves .smd dumps and leaves raw images untouched', () => {
    const rom = buildSyntheticRom();
    const smd = new Uint8Array(512 + rom.length);
    smd[8] = 0xaa;
    smd[9] = 0xbb;
    for (let i = 0; i < rom.length; i++) {
      const block = (i / 16384) | 0;
      const within = i % 16384;
      smd[512 + block * 16384 + (within % 2 ? 8192 : 0) + (within >> 1)] = rom[i]!;
    }
    const extracted = extractRomFromBytes(smd);
    expect(extracted.fileName).toBe('rom.md');
    expect(extracted.bytes).toEqual(rom);
    expect(extractRomFromBytes(rom).bytes).toEqual(rom);
  });

  it('rejects short, foreign, and ROM-less inputs', () => {
    expect(() => parseFireSharkRom(new Uint8Array(1_000))).toThrow(/at least/);
    const foreign = buildSyntheticRom();
    writeText(foreign, 0x120, 'SOME OTHER GAME                 ');
    writeText(foreign, 0x140, '                SOME OTHER GAME');
    expect(() => parseFireSharkRom(foreign)).toThrow(/FIRE SHARK/);
    expect(() => extractRomFromBytes(buildZip([{ name: 'notes.txt', payload: Buffer.from('hi'), method: 0, rawSize: 2 }]))).toThrow(/no \.md/);
  });

  it('is deterministic: the fingerprint is identical on every parse', () => {
    const rom = buildSyntheticRom();
    expect(fingerprint(parseFireSharkRom(rom))).toBe(fingerprint(parseFireSharkRom(buildSyntheticRom())));
  });

  it('round-trips the campaign through IndexedDB and falls back to memory', async () => {
    await clearClassicRomData();
    expect(await hasClassicRomData()).toBe(false);
    const parsed = parseFireSharkRom(buildSyntheticRom());
    await saveClassicRomData(parsed);
    expect(await hasClassicRomData()).toBe(true);
    expect(fingerprint((await loadClassicRomData())!)).toBe(fingerprint(parsed));
    await clearClassicRomData();
    expect(await loadClassicRomData()).toBeNull();

    const globals = globalThis as unknown as { indexedDB: IDBFactory | undefined };
    const previous = globals.indexedDB;
    globals.indexedDB = undefined;
    try {
      vi.resetModules();
      const memory = await import('../../src/storage/romCampaignStore');
      await memory.saveClassicRomData(parsed);
      expect(await memory.hasClassicRomData()).toBe(true);
      expect(fingerprint((await memory.loadClassicRomData())!)).toBe(fingerprint(parsed));
      await memory.clearClassicRomData();
      expect(await memory.hasClassicRomData()).toBe(false);
    } finally {
      globals.indexedDB = previous;
    }
  });

  it.skipIf(!hasLocalRom)('parses the live local Fire Shark (Europe) ROM', () => {
    const parsed = parseFireSharkRom(extractRomFromBytes(new Uint8Array(readFileSync(LOCAL_ROM))).bytes);
    expect(parsed.romTitle).toBe('FIRE SHARK');
    expect(parsed.splines).toHaveLength(768);
    expect(parsed.splines.some((s) => s.steps.length > 0)).toBe(true);
    expect(parsed.stages).toHaveLength(10);
    expect(parsed.spawns.length).toBeGreaterThanOrEqual(3_500);
    for (let s = 0; s < 10; s++) expect(parsed.spawns.filter((sp) => sp.stageIndex === s).length).toBeGreaterThanOrEqual(250);
    expect(parsed.spawns.some((sp) => sp.enemyClass >= 0x40)).toBe(true);
    expect(parsed.enemyClasses).toHaveLength(70);
    for (const stage of parsed.stages) {
      expect(stage.tiles).toHaveLength(stage.rowCount * 20);
      expect(stage.tiles.every((t) => (t & 0x7f) <= SEMANTIC_TILE_KIND.FORTRESS_WALL)).toBe(true);
    }
  });
});
