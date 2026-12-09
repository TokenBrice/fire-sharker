// Fire Sharker v0.8 — Art & presentation switch (IMPLEMENTATION_PLAN_V0.8.md §6 Phase 6).
//
// Phase 6 removed the `?v8art=0` legacy opt-out and the `?v8track=` shootout switch: the v0.8
// pipeline (manifest-loaded sprites, stage tile terrain, rebuilt 1× FX, restyled UI, optional CRT)
// is the sole rendering path.

export function isV8ArtEnabled(): boolean {
  return true;
}
