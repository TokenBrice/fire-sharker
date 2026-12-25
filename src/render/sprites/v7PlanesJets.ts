// p1 (v7-planes-jets, IMPLEMENTATION_PLAN_V0.8.md §3.2 / §5.2): v0.8 Track S art for the three v0.7 jets, only
// on the v0.8 art path. The bank frames reach the renderer through the pack manifest (`replaces` on every
// `plane_{seeker,beam,spread}_{p1,p2}_{bm2..bp2}`), so this file only carries what a manifest cannot: where the
// afterburner flicker frames attach on each bank frame.
//
// Attach points are logical px from the hull anchor (= the sim hitbox centre), measured on the compiled frames by
// tools/pixelmask/v7-planes-jets/attach.mjs: x is where the plume's anchor goes, y is the first free row under the
// nozzle (the plume's row 0). See assets/sprites/v7-planes-jets/MAPPING.md.
import type { WeaponId } from '@content/types';
import type { BankIdx } from './bakery/weaponPlanes';

type Px = readonly [number, number];

export interface V7JetExhaust {
  /** Frames are `${base}${n}`, n < frames. */
  readonly base: string;
  readonly frames: number;
  /** Nozzle attach points per bank step (one plume per entry). */
  readonly nozzles: Readonly<Record<BankIdx, readonly Px[]>>;
}

export const V7_JET_EXHAUST: Readonly<Partial<Record<WeaponId, V7JetExhaust>>> = {
  // VX-5 Volt Wasp: one 4 px sting plume on the centreline.
  wpn_seeker: {
    base: 'v8s_jet_wasp_exhaust_',
    frames: 4,
    nozzles: { [-2]: [[-1, 17]], [-1]: [[-1, 17]], [0]: [[0, 17]], [1]: [[1, 17]], [2]: [[1, 17]] },
  },
  // PL-7 Prism Lancer: twin 3 px plumes under the tail (symmetric around anchor x = 0).
  wpn_beam: {
    base: 'v8s_jet_lancer_exhaust_',
    frames: 4,
    nozzles: {
      [-2]: [[-3, 21], [1, 21]],
      [-1]: [[-2, 21], [1, 21]],
      [0]: [[-2, 21], [2, 21]],
      [1]: [[-1, 21], [2, 21]],
      [2]: [[-1, 21], [3, 21]],
    },
  },
  // FS-2 Cyan Shrike: one 3 px plume per nacelle (symmetric around anchor x = 0).
  wpn_spread: {
    base: 'v8s_jet_shrike_exhaust_',
    frames: 4,
    nozzles: {
      [-2]: [[-5, 14], [3, 14]],
      [-1]: [[-6, 14], [4, 14]],
      [0]: [[-5, 14], [5, 14]],
      [1]: [[-4, 14], [6, 14]],
      [2]: [[-3, 14], [5, 14]],
    },
  },
  // KX-6 Cobalt Glaive: twin 3 px plumes under the rear crescent nacelles (symmetric around anchor x = 0).
  wpn_chakram: {
    base: 'v8s_jet_chakram_exhaust_',
    frames: 4,
    nozzles: {
      [-2]: [[-7, 10], [6, 10]],
      [-1]: [[-8, 10], [7, 10]],
      [0]: [[-8, 10], [8, 10]],
      [1]: [[-7, 10], [8, 10]],
      [2]: [[-6, 10], [7, 10]],
    },
  },
};

/** Exhaust frame id for a render tick (a new frame every 2 ticks, staggered per pilot). */
export function v7JetExhaustFrame(spec: V7JetExhaust, vfxTick: number, pilot: number): string {
  return `${spec.base}${((vfxTick >> 1) + pilot * 2) % spec.frames}`;
}
