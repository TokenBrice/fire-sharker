// a2: Classic Stage 8 regenerates its committed tileset and visual map byte for byte, and the option-gated
// seaLagoon.mjs extensions keep Classic Stage 2 and Classic Stage 3 byte-identical.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assembleStage, type StageConfigModule } from '../../tools/tilegen/stage/assemble.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

async function check(stage: string): Promise<void> {
  const mod = (await import(`../../tools/tilegen/stage/configs/${stage}.mjs`)) as StageConfigModule;
  const { files } = assembleStage(ROOT, mod);
  for (const [rel, bytes] of Object.entries(files)) expect(Buffer.compare(readFileSync(`${ROOT}${rel}`), bytes), rel).toBe(0);
}

describe('tilegen stage classic_s8 regeneration (a2)', () => {
  it('classic_s2 remains byte-identical', () => check('classic_s2'), 60_000);
  it('classic_s3 remains byte-identical', () => check('classic_s3'), 60_000);
  it('classic_s8 regenerates its committed tileset and map', () => check('classic_s8'), 60_000);
});
