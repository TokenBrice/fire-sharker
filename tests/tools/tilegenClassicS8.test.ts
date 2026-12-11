// a2: Classic Stage 8 regenerates its committed tileset and visual map byte for byte, and the option-gated
// seaLagoon.mjs extensions keep Classic Stage 2 and Classic Stage 3 byte-identical.
import { describe, it } from 'vitest';
import { check } from './checkClassicStage';

describe('tilegen stage classic_s8 regeneration (a2)', () => {
  it('classic_s2 remains byte-identical', () => check('classic_s2'), 60_000);
  it('classic_s3 remains byte-identical', () => check('classic_s3'), 60_000);
  it('classic_s8 regenerates its committed tileset and map', () => check('classic_s8'), 60_000);
});
