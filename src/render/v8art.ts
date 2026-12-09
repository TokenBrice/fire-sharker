// Fire Sharker v0.8 — Phase 1 pilot art switch (IMPLEMENTATION_PLAN_V0.8.md §6 Phase 1).
//
// All Phase 1 pilot art (manifest-loaded sprites, tile-based Classic Stage 2 terrain, rebuilt FX) sits behind
// this single runtime flag so the shipped look and every existing test stay unchanged until the owner signs
// off the Phase 1 gate. Enable with `?v8art=1`; pick the sprite shootout track with `?v8track=L|S|P`
// (L = 3D-rendered, S = pixel-mask grid, P = PixelLab-derived).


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

// p2 (wave 4): the interim mapping that drew the Track S `v8s_player_*` hull for the P1 MK-I Fire Shark
// (`V8_PLAYER_PLANE` / `v8PlayerPlaneArt`) is retired. Plane art now comes only from pack frames that `replaces`
// `plane_<key>_p{1|2}_<bank>` (assets/sprites/v7-planes-*), with attach points in src/render/sprites/v8PlaneRigs.ts.
