// Boss-only code-painted frames for `boss_c4_rail_dome` (v0.8 b4). Smoke, soot, fire, glows, lamps and sparks reuse the
// Stage 3 painters under this pack's prefix; steam (pale relief-valve and stack puffs) and the solid silhouettes the
// rig draws as translucent ground shadows (hull, trestle) are painted here. Deterministic; ramps from units.json.

import { OUTLINE_HEX, silhouette, type Frame } from '../../render.ts';
import { fxFrames as c3Fx } from '../bossC3/fx.ts';
import { blank, hash, setPx } from './lib.ts';

/** Hull ground shadow offset (screen px): long and hard to the lower-right. The rig draws it with this offset. */
export const HULL_SHADOW = [12, 16] as const;
/** Trestle shadow offset onto the gorge below (the chasm is deep, so it falls far). */
export const TRESTLE_SHADOW = [7, 18] as const;

const KEEP = /^v8b_c3_(smoke|soot|bigsmoke|bigsoot|fire|bigfire|spark|lamp|glow)/;

function steamFrame(k: number): Frame {
  const s = 18, c = s / 2;
  const f = blank(s, s);
  const r = 2.2 + k * 1.15;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > r) continue;
    if (k >= 3 && hash(x, y, 90 + k) < 0.16 + 0.08 * k && d > r * 0.5) continue;
    const lit = (c - x) + (c - y) > r * 0.5;
    const shade = (x - c) + (y - c) > r * 0.55;
    setPx(f, x, y, 'livery_ivory', (k >= 4 ? 2 : 3) + (lit ? 1 : shade ? -1 : 0));
  }
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (const [id, f, ax, ay] of c3Fx()) if (KEEP.test(id)) out.push([id.replace('v8b_c3_', 'v8b_c4_'), f, ax, ay]);
  for (let k = 0; k < 6; k++) out.push([`v8b_c4_steam_${k}`, steamFrame(k), 9, 9]);
  return out;
}

/** Solid silhouette in the outline colour (drawn translucent by the rig as a cast shadow). */
export const shadowOf = (f: Frame): Frame => silhouette(f, OUTLINE_HEX);
