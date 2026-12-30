import { it } from 'vitest';
import { check } from './checkClassicStage';

// Keep both sea references (S2 original, S3 lagoon) alongside the later stage regressions.
it.each(['classic_s2', 'classic_s3', 'classic_s5', 'classic_s7', 'classic_s8'])(
  '%s regenerates its committed tileset and map',
  { timeout: 60_000 },
  check,
);
