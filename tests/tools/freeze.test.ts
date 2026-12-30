import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readArtPins, readSimPins, rewritePins } from '../../scripts/freeze.mjs';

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

  it('rejects missing, duplicate, and nonliteral pins', () => {
    expect(() => readSimPins('// const CONTENT_HASH_V07_REFREEZE_2 = 123;', goldenText)).toThrow(/initializer/);
    expect(() => readSimPins(contentText, goldenText.replace('core_2:', 'core_1:'))).toThrow(/Duplicate/);
    expect(() => readSimPins(contentText, goldenText.replace('0xab_cd_ef01', '0x10 + 2'))).toThrow(/literal/);
  });
});

describe('freeze art pins', () => {
  const digest = 'a'.repeat(64);
  const next = 'b'.repeat(64);

  it('keeps comments, quotes, and neighboring pack pins when a digest is shared', () => {
    const source = `
const PINNED: Record<string, { manifest: string; image: string }> = {
  's2-small': { manifest: '${digest}', image: '${digest}' },
  'c-small': { image: '${digest}', manifest: "${digest}" }, // ${digest}
};
`;
    const [manifest, image] = readArtPins(source, 'c-small');
    expect(manifest?.value).toBe(digest);
    expect(rewritePins(source, [
      { pin: manifest!, current: next },
      { pin: image!, current: digest },
    ])).toBe(source.replace(`"${digest}"`, `"${next}"`));
  });

  it('reads standalone immutable pin objects and rejects malformed digests', () => {
    const source = `const PINNED = { manifest: '${digest}', image: '${next}' } as const;`;
    expect(rewritePins(source, [{ pin: readArtPins(source, 'core-s1-boss')[1]!, current: digest }])).toBe(
      source.replace(next, digest),
    );
    expect(() => readArtPins(source.replace(next, '123'), 'core-s1-boss')).toThrow(/SHA-256/);
  });
});

it('rewrites only the selected Core table row and reads manifest and image pins for bosses and units', () => {
  const old = 'a'.repeat(64);
  const current = 'b'.repeat(64);
  const source = `
const CASES = [
  { dir: 'core-s7-boss', manifestSha: '${old}', imageSha: '${old}' },
  { dir: 'core-s10-boss', manifestSha: '${old}', imageSha: '${old}' },
];
const UNIT_PACKS = [
  { dir: 'core-s7-units', manifestSha: '${old}', expectedImageSha: '${old}' },
  { dir: 'core-s8-units', manifestSha: '${old}', expectedImageSha: '${old}' },
];
`;
  const boss = readArtPins(source, 'core-s10-boss');
  expect(boss.map(p => p.name)).toEqual(['manifest', 'image']);
  expect(rewritePins(source, [{ pin: boss[0]!, current }])).toBe(
    source.replace(`'core-s10-boss', manifestSha: '${old}'`, `'core-s10-boss', manifestSha: '${current}'`),
  );
  const units = readArtPins(source, 'core-s7-units');
  expect(units.map(p => p.name)).toEqual(['manifest', 'image']);
  expect(rewritePins(source, units.map(pin => ({ pin, current })))).toBe(source.replace(
    `'core-s7-units', manifestSha: '${old}', expectedImageSha: '${old}'`,
    `'core-s7-units', manifestSha: '${current}', expectedImageSha: '${current}'`,
  ));
  expect(() => readArtPins(source.replace(`'core-s8-units', manifestSha: '${old}', `, "'core-s8-units', "), 'core-s8-units'))
    .toThrow(/core-s8-units\/manifest/);
  expect(() => readArtPins(source, 'core-s9-units')).toThrow(/one row/);
});

describe('freeze CLI', () => {
  it.each([
    ['--pack', ['art', '--pack', 'core-s7-units', '--pack', 'core-s8-units']],
    ['--reason', ['sim', '--write', '--reason', 'a', '--reason', 'b']],
    ['--write', ['art', '--', '--write', '--pack', 'core-s7-units', '--write']],
  ])('rejects a repeated %s with exit 2 before reading or writing pins', (flag, args) => {
    const result = spawnSync(process.execPath, ['scripts/freeze.mjs', ...args], { encoding: 'utf8' });
    if (result.error) throw result.error;
    expect(result.stderr).toContain(`Use ${flag} once.`);
    expect(result.stdout).toBe('');
    expect(result.status).toBe(2);
  });

  it('names every G-doc-pins document after a CONTENT_HASH write, and stays quiet otherwise', async () => {
    const { docPinReminder } = await import(new URL('../../scripts/freeze.mjs', import.meta.url).href);
    const { content } = readSimPins(contentText, goldenText);
    const guard = readFileSync('tests/sim/v07Freeze.test.ts', 'utf8').split("describe('G-doc-pins")[1]!;
    const docs = [.../for \(const rel of \[([^\]]+)\]/.exec(guard)![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(docs).toHaveLength(3);
    expect(docPinReminder(content, 4_000_001_000)).toBe(
      `Update CONTENT_HASH = 4_000_001_000 by hand in the same commit (G-doc-pins): ${docs.join(', ')}`,
    );
    expect(docPinReminder(content, content.value)).toBeNull();
  });
});
