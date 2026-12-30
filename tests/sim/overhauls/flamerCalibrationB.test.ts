import { describe, it } from 'vitest';
import { INPUT_BIT } from '@sim/state/world';
import { HYDRA, expectBand, fam, onAxis, owning, type LiveCell } from './flamerHarness';

const { RIGHT, LEFT } = INPUT_BIT;

describe('Fire Shark W10d council cells (realized boss damage vs the plain plane under the same inputs)', () => {
  for (const strafe of [RIGHT, LEFT] as const) {
    for (const bomb of [false, true]) {
      it(`Wide Wings / Hydra lean: strafe ${strafe === RIGHT ? 'right' : 'left'}, bomb ${bomb}`, () => {
        const cells: LiveCell[] = [];
        for (const c of [...onAxis, { aheadPx: 140, offPx: 40 }, { aheadPx: 200, offPx: -80 }]) {
          for (const level of [1, 6] as const) cells.push({ ...c, level, bomb, strafe, focused: false });
        }
        expectBand(cells, owning(fam(HYDRA, 1)));
      }, 180_000);
    }
  }
});
