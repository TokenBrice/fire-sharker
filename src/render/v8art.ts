// Fire Sharker v0.8 — Phase 1 pilot art switch (IMPLEMENTATION_PLAN_V0.8.md §6 Phase 1).
//
// All Phase 1 pilot art (manifest-loaded sprites, tile-based Classic Stage 2 terrain, rebuilt FX) sits behind
// this single runtime flag so the shipped look and every existing test stay unchanged until the owner signs
// off the Phase 1 gate. Enable with `?v8art=1`; pick the sprite shootout track with `?v8track=L|S|P`
// (L = 3D-rendered, S = pixel-mask grid, P = PixelLab-derived).

import type { WeaponId } from '@content/types';

export type V8SpriteTrack = 'L' | 'S' | 'P';

function param(name: string): string | null {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name);
}

export function isV8ArtEnabled(): boolean {
  return param('v8art') === '1';
}

export function v8SpriteTrack(): V8SpriteTrack {
  const t = param('v8track');
  return t === 'S' || t === 'P' ? t : 'L';
}

/**
 * v0.7 merge (wave 3 m0): v0.7 replaced the four airframes with five weapon-bound planes
 * (`plane_<seeker|beam|spread|flamer|flame>_p{1|2}_<bm2|bm1|b0|bp1|bp2>`). The v0.8 Track S player hull
 * (`v8s_player_*`, a red single-prop fighter) stands in for the plane it is closest to, the MK-I Fire Shark
 * (`wpn_flamer`, P1 Crimson). The other four planes and every P2 plane keep their v0.7 sprites until their
 * v0.8 hulls are drawn.
 */
export const V8_PLAYER_PLANE: WeaponId = 'wpn_flamer';

/** True when `?v8art=1` draws this pilot's plane with the v0.8 player hull (callers also check the flag). */
export function v8PlayerPlaneArt(weaponId: WeaponId, pilot: 0 | 1): boolean {
  return pilot === 0 && weaponId === V8_PLAYER_PLANE;
}
