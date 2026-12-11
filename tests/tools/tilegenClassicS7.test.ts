// t7: Classic Stage 7 (Metropolis & Canal) regenerates its committed tileset and visual map byte for byte,
// and existing stages classic_s2 and classic_s3 remain byte-identical.
import { describe, it } from 'vitest';
import { check } from './checkClassicStage';

describe('tilegen stage classic_s7 regeneration (t7)', () => {
  it('classic_s2 remains byte-identical', () => check('classic_s2'), 60_000);
  it('classic_s3 remains byte-identical', () => check('classic_s3'), 60_000);
  it('classic_s7 regenerates its committed tileset and map', () => check('classic_s7'), 60_000);
});
