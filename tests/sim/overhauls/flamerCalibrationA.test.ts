import { describe, it } from 'vitest';
import { NOVA, OFF_AXIS, expectBand, fam, onAxis, owning, stillCells } from './flamerHarness';

describe('Fire Shark W10d council cells (realized boss damage vs the plain plane under the same inputs)', () => {
  it.each([...onAxis, ...OFF_AXIS])('White-Hot / Solar Flare: $aheadPx ahead, $offPx off axis', position => {
    expectBand(stillCells([position], true), owning(fam(NOVA, 1)));
  }, 180_000);
});
