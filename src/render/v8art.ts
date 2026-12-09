// Fire Sharker v0.8 — Art & presentation switch (IMPLEMENTATION_PLAN_V0.8.md §6 Phase 6).
//
// The v0.8 look (manifest-loaded sprites, stage tile terrain, rebuilt FX, restyled UI, optional CRT)
// is the default. Opt out to the legacy procedural look with `?v8art=0`. Pick the Phase 1 shootout
// track with `?v8track=L|S|P` (L = 3D-rendered, S = pixel-mask grid, P = PixelLab-derived).


export type V8SpriteTrack = 'L' | 'S' | 'P';

function param(name: string): string | null {
  return typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name);
}

export function isV8ArtEnabled(): boolean {
  return param('v8art') !== '0';
}

export function v8SpriteTrack(): V8SpriteTrack {
  const t = param('v8track');
  return t === 'S' || t === 'P' ? t : 'L';
}

// p2 (wave 4): the interim mapping that drew the Track S `v8s_player_*` hull for the P1 MK-I Fire Shark
// (`V8_PLAYER_PLANE` / `v8PlayerPlaneArt`) is retired. Plane art now comes only from pack frames that `replaces`
// `plane_<key>_p{1|2}_<bank>` (assets/sprites/v7-planes-*), with attach points in src/render/sprites/v8PlaneRigs.ts.
