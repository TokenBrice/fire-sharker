// Render-only sockets for the 1× player packs. All offsets are logical pixels from the hull
// anchor (hitbox centre), +y aft. The manifests map each bank and livery via `replaces`.
// Prop disc sources: tools/pixelmask/v7-planes-props/attach.json and the pack's MAPPING.md.

import type { WeaponId } from '@content/types';
import type { BankIdx } from './bakery/weaponPlanes';

interface NoseRig {
  /** Muzzle flash and vertical fire clip lifts above the hitbox, shared with the VFX sampler. */
  readonly muzzleDy: number;
  readonly nozzleDy: number;
}

interface PropPlaneRig extends NoseRig {
  /** Prop disc frames are `${propBase}${n}`, `n` in `0 .. propFrames - 1` (replace the legacy `fx_prop_blur_*`). */
  readonly propBase: string;
  readonly propFrames: number;
  /** Prop disc centres per bank step. */
  readonly props: Readonly<Record<BankIdx, readonly (readonly [number, number])[]>>;
  /** Per-bank nose X offset (logical px from hull anchor) for prop muzzle flares. */
  readonly noseX: Readonly<Record<BankIdx, number>>;
  /** Wing-pod / wingtip-pip spread relative to the v0.7 hull sockets (`PLANE_WING_POD_SOCKETS`). */
  readonly socketScale: number;
  /** Wingtip-pip spread relative to the v0.7 half span (pips must stay on the wingtips). */
  readonly pipScale: number;
}

/** p2: MK-I Fire Shark (`wpn_flamer`) and HG-9 Torch Bulwark (`wpn_flame`), pack `v7-planes-props`. */
const PROP_PLANE_RIGS: Partial<Record<WeaponId, PropPlaneRig>> = {
  wpn_flamer: {
    propBase: 'v8s_plane_flamer_prop_',
    propFrames: 4,
    props: { [-2]: [[-2, -15]], [-1]: [[-1, -15]], [0]: [[0, -15]], [1]: [[1, -15]], [2]: [[2, -15]] },
    noseX: { [-2]: -2, [-1]: -1, [0]: 0, [1]: 1, [2]: 2 },
    socketScale: 1.6,
    pipScale: 1.6,
    muzzleDy: 13,
    nozzleDy: 12,
  },
  wpn_flame: {
    propBase: 'v8s_plane_flame_prop_',
    propFrames: 4,
    props: {
      [-2]: [[-12, -14], [12, -14]],
      [-1]: [[-12, -14], [13, -14]],
      [0]: [[-13, -14], [13, -14]],
      [1]: [[-13, -14], [12, -14]],
      [2]: [[-12, -14], [11, -14]],
    },
    noseX: { [-2]: -2, [-1]: -1, [0]: 0, [1]: 1, [2]: 2 },
    socketScale: 1.8,
    pipScale: 1.4,
    muzzleDy: 19,
    nozzleDy: 18,
  },
};

type Point = readonly [number, number];

export interface JetAttachments {
  readonly nose: Point;
  readonly left: Point;
  readonly right: Point;
}

interface JetPlaneRig extends NoseRig {
  readonly banks: Readonly<Record<BankIdx, JetAttachments>>;
}

export type V8PlaneRig = PropPlaneRig | JetPlaneRig;

// Measured on v7-planes-jets/sheet.png from the manifest anchor. Nose is the centre of the
// leading edge, tips are the aft edges of the outermost wing pixels. Both liveries share masks.
const JET_PLANE_RIGS: Partial<Record<WeaponId, JetPlaneRig>> = {
  wpn_beam: {
    muzzleDy: 17, nozzleDy: 17,
    banks: {
      [-2]: { nose: [-1, -17], left: [-8.5, 18], right: [9.5, 18] },
      [-1]: { nose: [0, -17], left: [-9.5, 18], right: [10.5, 18] },
      [0]: { nose: [0.5, -17], left: [-10.5, 18], right: [11.5, 18] },
      [1]: { nose: [1, -17], left: [-9.5, 18], right: [10.5, 18] },
      [2]: { nose: [2, -17], left: [-8.5, 18], right: [9.5, 18] },
    },
  },
  wpn_seeker: {
    muzzleDy: 12, nozzleDy: 12,
    banks: {
      [-2]: { nose: [-0.5, -12], left: [-9.5, 1], right: [12.5, -1] },
      [-1]: { nose: [0, -13], left: [-12.5, -2], right: [14.5, -1] },
      [0]: { nose: [0.5, -12], left: [-13.5, -1], right: [14.5, -1] },
      [1]: { nose: [1, -13], left: [-13.5, -1], right: [13.5, -2] },
      [2]: { nose: [1.5, -12], left: [-11.5, -1], right: [10.5, 1] },
    },
  },
  wpn_spread: {
    muzzleDy: 12, nozzleDy: 12,
    banks: {
      [-2]: { nose: [-1, -13], left: [-11.5, 10], right: [17.5, 9] },
      [-1]: { nose: [0, -13], left: [-15.5, 9], right: [18.5, 10] },
      [0]: { nose: [0.5, -12], left: [-17.5, 10], right: [18.5, 10] },
      [1]: { nose: [1, -13], left: [-17.5, 10], right: [16.5, 9] },
      [2]: { nose: [2, -13], left: [-16.5, 9], right: [12.5, 10] },
    },
  },
  // KX-6 Cobalt Glaive: crescent boomerang flying-wing (31×20 b0, measured on v7-planes-jets/sheet.png).
  wpn_chakram: {
    muzzleDy: 8, nozzleDy: 8,
    banks: {
      [-2]: { nose: [-0.5, -8], left: [-10.5, -3], right: [14.5, -6] },
      [-1]: { nose: [-0.5, -8], left: [-13.5, -5], right: [16.5, -6] },
      [0]: { nose: [0.5, -8], left: [-14.5, -4], right: [15.5, -4] },
      [1]: { nose: [1.5, -8], left: [-15.5, -6], right: [14.5, -5] },
      [2]: { nose: [1.5, -8], left: [-13.5, -6], right: [11.5, -3] },
    },
  },
};

export function v8JetAttachments(weaponId: WeaponId, bank: BankIdx): JetAttachments | undefined {
  return JET_PLANE_RIGS[weaponId]?.banks[bank];
}

/** Rig of the loaded 1× plane art. Callers check the pack alias before using it. */
export function v8PlaneRig(weaponId: WeaponId): V8PlaneRig | undefined {
  return PROP_PLANE_RIGS[weaponId] ?? JET_PLANE_RIGS[weaponId];
}
