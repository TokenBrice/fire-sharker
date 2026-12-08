// w3: the stage pipeline's lagoon sea layers (tools/tilegen/stage/seaLagoon.mjs) regenerate the committed Classic Stage 3
// assets byte for byte, and extending the sea stage left Stage 2 byte-identical (same as `build.mjs <stage> --check`).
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

describe('tilegen stage sea layers (w3)', () => {
  it('classic_s2 is byte-identical with the lagoon layers in the pipeline', () => check('classic_s2'), 60_000);
  it('classic_s3 regenerates its committed tileset and map', () => check('classic_s3'), 60_000);
});
