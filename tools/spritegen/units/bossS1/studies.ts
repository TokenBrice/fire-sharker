// Round-0 silhouette + value studies for `boss_s1_colossus` (v0.8 k1): A (land battleship, four corner track units)
// and B (narrow mobile fortress, tandem tracks, stepped keep), full size over the green valley, with silhouettes and
// greyscale value views. Evidence only (never shipped).

import { render, silhouette } from '../../render.ts';
import { blit, greyscale, shadow, type Img } from '../bossC3/compose.ts';
import { groundImage } from './ground.ts';
import { HULL_SPEC, HULL_SPEC_B, SOCKETS, TRACKS, TRACKS_B, TRACK_SPEC, hullDecals, hullMesh, trackMesh, type Variant } from './hull.ts';
import { CORE_SPEC, TURRET_SPEC, coreMesh, turretMesh, type TurretKey } from './parts.ts';

/** Boss origin on the 270 x 360 field (sim hover y 90). */
export const BX = 135, BY = 90;

export function studyScene(v: Variant, kind: 'valley' | 'plate' = 'valley'): { scene: Img; sil: Img } {
  const spec = v === 'A' ? HULL_SPEC : HULL_SPEC_B;
  const hull = render(hullMesh(v), spec, hullDecals(v));
  const track = render(trackMesh(0), TRACK_SPEC);
  const tracks = v === 'A' ? TRACKS : TRACKS_B;
  const scene = groundImage(270, 360, 0, kind);
  const sil = groundImage(270, 360, 0, kind);
  for (const [x, y] of tracks) shadow(scene, track, BX + x + 10, BY + y + 12, TRACK_SPEC.ax, TRACK_SPEC.ay, 0.55);
  shadow(scene, hull, BX + 10, BY + 12, spec.ax, spec.ay, 0.55);
  for (const [x, y] of tracks) blit(scene, track, BX + x, BY + y, TRACK_SPEC.ax, TRACK_SPEC.ay);
  blit(scene, hull, BX, BY, spec.ax, spec.ay);
  for (const k of ['fl', 'fr', 'rl', 'rr'] as TurretKey[]) {
    const [x, y] = SOCKETS.turrets[k];
    const t = render(turretMesh(k, 0), TURRET_SPEC);
    blit(scene, t, BX + x, BY + y, TURRET_SPEC.ax, TURRET_SPEC.ay);
  }
  const c = render(coreMesh('locked'), CORE_SPEC);
  blit(scene, c, BX, BY, CORE_SPEC.ax, CORE_SPEC.ay);
  for (const [x, y] of tracks) shadow(sil, silhouette(track), BX + x, BY + y, TRACK_SPEC.ax, TRACK_SPEC.ay, 1);
  shadow(sil, silhouette(hull), BX, BY, spec.ax, spec.ay, 1);
  return { scene, sil };
}
export { greyscale };
