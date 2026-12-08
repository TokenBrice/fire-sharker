// enemy_gunboat, Track L: the Phase 1 pilot gunboat (tools/spritegen/units/gunboat.ts), re-issued for the Stage 2
// pack with the shared 9-frame convention (d00 = west, d04 = south, d08 = east; hull-local, follows the hull).

import type { Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { GUNBOAT_HULL_SPEC, GUNBOAT_TURRET_RING, GUNBOAT_TURRET_SPEC, gunboatHullMesh, gunboatTurretMesh, gunboatWreck } from '../gunboat.ts';

export const GUNBOAT_RING = GUNBOAT_TURRET_RING;
export const GUNBOAT_SPEC: RenderSpec = GUNBOAT_HULL_SPEC;
export const GUNBOAT_TURRET_SPEC2: RenderSpec = GUNBOAT_TURRET_SPEC;
export const gunboatHull = (): Mesh => gunboatHullMesh();
export const gunboatTurret = (): Mesh => gunboatTurretMesh();
export const gunboatWreck2 = (): { mesh: Mesh; decals: Decal[] } => gunboatWreck();
