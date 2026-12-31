import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readArtPins, readDocPin, readSimPins, rewritePins } from '../../scripts/freeze.mjs';

const contentText = `
// const CONTENT_HASH_V07_REFREEZE_2 = 1_234_567;
const CONTENT_HASH_V07_REFREEZE_2 = 1_234_567; // freeze history: 1_234_567
const SIM_SCHEMA_VERSION = 6;
const REPLAY_FORMAT_VERSION = 4;
`;
const goldenText = `
export const GOLDEN_SECTOR_SEEDS = { core_1: 0x0000000a };
export const GOLDEN_SECTOR_HASHES: Readonly<Record<string, number>> = {
  core_1: 0x0000000a, // previously 0x0000000a
  core_2: 0xab_cd_ef01,
};
export const GOLDEN_CLASSIC_STAGE_HASHES = { classic_s1: 0X000A_BCDE } as const;
`;

describe('freeze sim pins', () => {
  it('parses decimal and hexadecimal pins and changes only requested literals', () => {
    const { content, sectors, classicStages } = readSimPins(contentText, goldenText);
    expect(content.value).toBe(1_234_567);
    expect(sectors.map(({ name, value }) => [name, value])).toEqual([['core_1', 10], ['core_2', 0xabcd_ef01]]);
    expect(classicStages[0]?.value).toBe(0x000a_bcde);
    expect(rewritePins(contentText, [{ pin: content, current: 4_000_001_000 }])).toBe(
      contentText.replace('1_234_567; // freeze', '4_000_001_000; // freeze'),
    );
    expect(rewritePins(goldenText, [
      { pin: classicStages[0]!, current: 0xcdef },
      { pin: sectors[0]!, current: 10 },
      { pin: sectors[1]!, current: 0xfedc_ba98 },
    ])).toBe(goldenText.replace('0X000A_BCDE', '0X0000_CDEF').replace('0xab_cd_ef01', '0xfe_dc_ba98'));
  });

  it('rejects missing, duplicate, malformed and misplaced Core gates pins', () => {
    const heading = '## Core gates\n';
    const span = '`CONTENT_HASH = 123`';
    for (const source of [span, heading, heading + span + span, heading + '`CONTENT_HASH = 12_3`',
      span + '\n' + heading, heading + '## History\n' + span, heading + span + '\n' + heading]) {
      expect(() => readDocPin(source), source).toThrow(/verification/);
    }
  });

  it('rewrites only the Core gates pin at its full document offset', () => {
    const span = '`CONTENT_HASH = 123`';
    const before = span + '\r\n## Core gates\r\n### Pins\r\n';
    const after = '\r\n## History\r\n' + span;
    const guide = before + span + after;
    expect(rewritePins(guide, [{ pin: readDocPin(guide), current: 1234 }])).toBe(before + '`CONTENT_HASH = 1_234`' + after);
  });

  it('rejects missing, duplicate, and nonliteral pins', () => {
    expect(() => readSimPins('// const CONTENT_HASH_V07_REFREEZE_2 = 123;', goldenText)).toThrow(/initializer/);
    expect(() => readSimPins(contentText, goldenText.replace('core_2:', 'core_1:'))).toThrow(/Duplicate/);
    expect(() => readSimPins(contentText, goldenText.replace('0xab_cd_ef01', '0x10 + 2'))).toThrow(/literal/);
  });
});

describe('freeze art pins', () => {
  const digest = 'a'.repeat(64);
  const next = 'b'.repeat(64);

  const source = `
const PACKS: readonly BossRow[] = [
  { dir: 'core-s7-boss', manifest: '${digest}', image: '${digest}', big: (e) => e.id === 'hull' },
  // re-pinned from ${digest}
  { dir: 'c-small', image: '${digest}', manifest: "${digest}" }, // ${digest}
  { dir: 'core-s7-units', manifest: '${digest}', image: '${digest}', size: { hull: [1, 2] } },
];
`;

  it('changes one row and keeps comments, quotes, and neighboring pack pins when a digest is shared', () => {
    const pins = readArtPins(source, 'c-small');
    expect(pins.map(({ name, value }) => [name, value])).toEqual([['manifest', digest], ['image', digest]]);
    expect(rewritePins(source, [
      { pin: pins[0]!, current: next },
      { pin: pins[1]!, current: digest },
    ])).toBe(source.replace(`"${digest}"`, `"${next}"`));
  });

  it.each(['core-s7-boss', 'core-s7-units'])('reads and rewrites both pins of %s through the same table', (pack) => {
    const pins = readArtPins(source, pack);
    expect(pins.map(({ name }) => name)).toEqual(['manifest', 'image']);
    expect(rewritePins(source, pins.map((pin) => ({ pin, current: next })))).toBe(source.replace(
      `'${pack}', manifest: '${digest}', image: '${digest}'`,
      `'${pack}', manifest: '${next}', image: '${next}'`,
    ));
  });

  it('rejects malformed digests, missing pins, absent or repeated rows, and other tables', () => {
    const row = `dir: 'core-s7-units', manifest: '${digest}'`;
    expect(() => readArtPins(source.replace(row, "dir: 'core-s7-units', manifest: '123'"), 'core-s7-units')).toThrow(/SHA-256/);
    expect(() => readArtPins(source.replace(row, "dir: 'core-s7-units'"), 'core-s7-units')).toThrow(/core-s7-units\/manifest/);
    expect(() => readArtPins(source, 'core-s9-units')).toThrow(/one row/);
    expect(() => readArtPins(source.replace("'core-s7-units'", "'c-small'"), 'c-small')).toThrow(/one row/);
    expect(() => readArtPins(source.replace('PACKS', 'STAGES'), 'c-small')).toThrow(/PACKS/);
  });
});

function installFreezeCli(cwd: string) {
  mkdirSync(join(cwd, 'scripts'));
  for (const script of ['scripts/freeze.mjs', 'scripts/probe-options.mjs', 'scripts/path-aliases.mjs']) {
    copyFileSync(script, join(cwd, script));
  }
  symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'junction');
}

describe('freeze CLI', () => {
  it.each([
    ['--pack', ['art', '--pack', 'core-s7-units', '--pack', 'core-s8-units']],
    ['--reason', ['sim', '--reason', 'a', '--reason', 'b']],
    ['--write', ['art', '--', '--write', '--write']],
  ])('rejects a repeated %s with exit 2 before reading or writing pins', (flag, args) => {
    const result = spawnSync(process.execPath, ['scripts/freeze.mjs', ...args], { encoding: 'utf8' });
    if (result.error) throw result.error;
    expect(result.stderr).toContain(`Use ${flag} once.`);
    expect(result.stdout).toBe('');
    expect(result.status).toBe(2);
  });

  it.each(["dir: 'core-s7-units'", '"dir"  :\n    "core-s7-units"'])('finds the owner for %s and refuses writes without imageSha256', dirProperty => {
    // The CLI resolves the repository relative to its own URL, independent of cwd.
    const cwd = mkdtempSync(join(tmpdir(), 'fs-freeze-'));
    try {
      installFreezeCli(cwd);
      const pack = 'core-s7-units';
      const dir = join(cwd, 'assets/sprites', pack);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ image: 'sheet.png' }));
      writeFileSync(join(dir, 'sheet.png'), 'fixture');
      mkdirSync(join(cwd, 'tests/render'), { recursive: true });
      const target = join(cwd, 'tests/render/artBibleUnitPacks.test.ts');
      const old = 'a'.repeat(64);
      const source = `const PACKS = [{ ${dirProperty}, manifest: '${old}', image: '${old}' }];`;
      writeFileSync(join(cwd, 'tests/render/artBibleOther.test.ts'), `const PACKS = []; // dir: '${pack}'`);
      writeFileSync(target, source);
      const result = spawnSync(process.execPath, ['scripts/freeze.mjs', 'art', '--pack', pack, '--write'], { cwd, encoding: 'utf8' });
      if (result.error) throw result.error;
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('imageSha256');
      expect(result.stdout).not.toContain('Wrote');
      expect(readFileSync(target, 'utf8')).toBe(source);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('writes the verification hash alongside the sim pin without touching other literals', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fs-freeze-'));
    try {
      for (const dir of ['src/content', 'tests/sim/bots', 'docs']) {
        mkdirSync(join(cwd, dir), { recursive: true });
      }
      installFreezeCli(cwd);
      const doc = join(cwd, 'docs/verification.md');
      const content = join(cwd, 'tests/sim/v07Freeze.test.ts');
      const golden = join(cwd, 'tests/sim/bots/campaignBots.ts');
      const guide = 'History 1_234_567\n## Core gates\n`SIM_SCHEMA_VERSION = 6`, `REPLAY_FORMAT_VERSION = 4`, `CONTENT_HASH = 1_234_567`.\n';
      writeFileSync(content, contentText);
      writeFileSync(golden, goldenText + `
        export function generateSectorGoldenReplay(id) {
          return { finalStateHash: GOLDEN_SECTOR_HASHES[id] ?? GOLDEN_CLASSIC_STAGE_HASHES[id] };
        }
      `);
      writeFileSync(join(cwd, 'src/content/registry.ts'), `
        export const CONTENT_HASH = 4_000_001_000;
        export const CONTENT_REGISTRY = { sectorOrder: ['core_1', 'core_2'], classicSectorOrder: ['classic_s1'] };
      `);
      const run = () => spawnSync(process.execPath, ['scripts/freeze.mjs', 'sim', '--write', '--reason', 'fixture'], {
        cwd, encoding: 'utf8',
      });
      writeFileSync(doc, guide + guide);
      const rejected = run();
      expect(rejected.status).toBe(1);
      expect(rejected.stderr).toContain('docs/verification.md');
      expect(readFileSync(content, 'utf8')).toBe(contentText);
      expect(readFileSync(doc, 'utf8')).toBe(guide + guide);

      writeFileSync(doc, guide);
      const result = run();
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(doc, 'utf8')).toBe(guide.replace('CONTENT_HASH = 1_234_567', 'CONTENT_HASH = 4_000_001_000'));
      expect(readFileSync(content, 'utf8')).toBe(contentText.replace('1_234_567; // freeze', '4_000_001_000; // freeze'));
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
