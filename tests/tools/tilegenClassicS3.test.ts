// w3: the stage pipeline's lagoon sea layers (tools/tilegen/stage/seaLagoon.mjs) regenerate the committed Classic Stage 3
// assets byte for byte, and extending the sea stage left Stage 2 byte-identical (same as `build.mjs <stage> --check`).
import { describe, it } from 'vitest';
import { check } from './checkClassicStage';

describe('tilegen stage sea layers (w3)', () => {
  it('classic_s2 is byte-identical with the lagoon layers in the pipeline', () => check('classic_s2'), 60_000);
  it('classic_s3 regenerates its committed tileset and map', () => check('classic_s3'), 60_000);
});
