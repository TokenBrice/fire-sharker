// enemy_light_tank, Track L: the Phase 1 pilot light tank (tools/spritegen/units/tank.ts), re-issued for the Stage 2
// pack with the shared direction convention (16 frames, d00 = facing up, clockwise) and re-checked on Stage 2 terrain.

import type { Mesh } from '../../mesh.ts';
import type { Decal, RenderSpec } from '../../render.ts';
import { TANK_TURRET_RING, tankHullMesh, tankTurretMesh, tankWreck } from '../tank.ts';

export const LIGHT_TANK_RING = TANK_TURRET_RING;
export const LIGHT_TANK_HULL_SPEC: RenderSpec = { w: 42, h: 42, ax: 21, ay: 21, coverage: 7, contrast: 'punchy' };
export const LIGHT_TANK_TURRET_SPEC: RenderSpec = { w: 30, h: 30, ax: 15, ay: 15, coverage: 7, contrast: 'punchy' };
export const LIGHT_TANK_WRECK_SPEC: RenderSpec = { w: 28, h: 32, ax: 14, ay: 16, coverage: 7, contrast: 'punchy' };

export const lightTankHull = (): Mesh => tankHullMesh();
export const lightTankTurret = (): Mesh => tankTurretMesh();
export const lightTankWreck = (): { mesh: Mesh; decals: Decal[] } => tankWreck();
