// p2 (wave 4): render-only rigs for the v0.8 player plane packs (`?v8art=1`).
//
// The planes themselves need no mapping code: each pack frame carries `"replaces": "plane_<key>_p{1|2}_<bank>"`,
// so `planeSpriteId()` resolves to the v0.8 art through the atlas aliases (one source of truth; the interim
// P1-only `v8s_player_*` stand-in for the MK-I Fire Shark is retired). The larger v0.8 hulls do need their own
// attach points: propeller discs per bank, wing-pod spread, muzzle-flash lift and the flamer ribbon nose clip.
// All values are logical px from the hull anchor (= hitbox centre), +y aft. They are RENDER-ONLY: the sim keeps
// its frozen v0.7 offsets (`PLANE_HULLS` / `noseOffsetFx`); mismatches are listed for the sim re-freeze in
// agents/graphics-review/wave4/p2/critique-log.md. Sources: tools/pixelmask/v7-planes-props/attach.json and the
// pack's MAPPING.md (assets/sprites/v7-planes-props/).

import type { WeaponId } from '@content/types';
import type { BankIdx } from './bakery/weaponPlanes';

export interface V8PlaneRig {
  /** Prop disc frames are `${propBase}${n}`, `n` in `0 .. propFrames - 1` (replace the legacy `fx_prop_blur_*`). */
  readonly propBase: string;
  readonly propFrames: number;
  /** Prop disc centres per bank step. */
  readonly props: Readonly<Record<BankIdx, readonly (readonly [number, number])[]>>;
  /** Wing-pod / wingtip-pip spread relative to the v0.7 hull sockets (`PLANE_WING_POD_SOCKETS`). */
  readonly socketScale: number;
  /** Wingtip-pip spread relative to the v0.7 half span (pips must stay on the wingtips). */
  readonly pipScale: number;
  /** Muzzle-flash lift above the hitbox (`m.kind === 'spread'` adds 2). */
  readonly muzzleDy: number;
  /** Flamer ribbons never draw below this lift (the nozzle mouths), instead of `muzzleNoseDyPx`. */
  readonly nozzleDy: number;
}

/** p2: MK-I Fire Shark (`wpn_flamer`) and HG-9 Torch Bulwark (`wpn_flame`), pack `v7-planes-props`. */
const PROP_PLANE_RIGS: Partial<Record<WeaponId, V8PlaneRig>> = {
  wpn_flamer: {
    propBase: 'v8s_plane_flamer_prop_',
    propFrames: 4,
    props: { [-2]: [[-2, -15]], [-1]: [[-1, -15]], [0]: [[0, -15]], [1]: [[1, -15]], [2]: [[2, -15]] },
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
    socketScale: 1.8,
    pipScale: 1.4,
    muzzleDy: 19,
    nozzleDy: 18,
  },
};

/** Rig of the v0.8 art for this plane, if one is defined (callers also check the flag / loaded pack). */
export function v8PlaneRig(weaponId: WeaponId): V8PlaneRig | undefined {
  return PROP_PLANE_RIGS[weaponId];
}
