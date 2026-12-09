// Boss-only code-painted frames for `boss_c7_bomber_trio` (v0.8 b7): spinning prop discs (lead and wingman sizes,
// plus a stopped feathered prop for dead engines), and the smoke / soot / fire / glow / lamp / spark set shared with
// the Stage 3 painter (re-issued under this pack's ids), plus metal shards for the break-ups.

import type { Frame } from '../../render.ts';
import { fxFrames as c3Fx } from '../bossC3/fx.ts';
import { blank, hash, setPx } from '../bossC3/lib.ts';

/** Prop disc seen from above: a thin blurred ellipse across the cowl front, two bright blade streaks rotating. */
function propFrame(k: number, R: number): Frame {
  const W = R * 2 + 1, H = 5;
  const f = blank(W, H);
  const cx = R, cy = 2;
  // blade streak positions sweep across the disc (projected rotation of a 3-blade prop)
  const ang = (k / 4) * ((Math.PI * 2) / 3);
  const streaks = [0, 1, 2].map((i) => Math.cos(ang + (i * Math.PI * 2) / 3) * R);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = (y - cy) * (R / 1.7);
    const d = Math.hypot(dx, dy);
    if (d > R + 0.3) continue;
    const near = streaks.some((s) => Math.abs(s - dx) < 1.1 && Math.abs(y - cy) <= 1);
    if (Math.abs(dx) <= 1 && y === cy) setPx(f, x, y, 'crane_gunmetal', 1);
    else if (near) setPx(f, x, y, 'livery_ivory', d > R - 1.5 ? 3 : 4);
    else if (y === cy || (Math.abs(y - cy) === 1 && d < R - 1)) setPx(f, x, y, 'crane_gunmetal', d > R - 1.5 ? 4 : 3);
  }
  return f;
}

/** Stopped (feathered) prop: three dark blades frozen across the cowl. */
function propStopFrame(R: number): Frame {
  const W = R * 2 + 1, H = 5;
  const f = blank(W, H);
  for (let x = 1; x < W - 1; x++) if (Math.abs(x - R) > 1) setPx(f, x, 2, 'dark_metal', 2);
  setPx(f, R, 2, 'crane_gunmetal', 1);
  setPx(f, R - 1, 2, 'crane_gunmetal', 2);
  setPx(f, R + 1, 2, 'crane_gunmetal', 1);
  setPx(f, 2, 1, 'dark_metal', 3);
  return f;
}

/** Twisted skin shards (silver-steel / crimson / metal) for break-ups, 4 spin frames each. */
function shardFrame(v: number, k: number): Frame {
  const f = blank(9, 9);
  const L = [4, 3, 3][v]!;
  const a = (k / 4) * Math.PI + v;
  const mat = v === 0 ? 'ship_upper_pale' : v === 1 ? 'crane_gunmetal' : 'livery_red';
  for (let i = -L; i <= L; i++) {
    const x = Math.round(4 + Math.cos(a) * i), y = Math.round(4 + Math.sin(a) * i * 0.8);
    setPx(f, x, y, mat, i < 0 ? 3 : 2);
    if (v === 0 && Math.abs(i) < 2) setPx(f, x + 1, y + 1, mat, 1);
  }
  if (hash(v, k, 3) < 0.5) setPx(f, 4, 4, 'core_amber', 3);
  return f;
}

/** [id, frame, anchorX, anchorY]. */
export function fxFrames(): [string, Frame, number, number][] {
  const out: [string, Frame, number, number][] = [];
  for (let k = 0; k < 4; k++) out.push([`v8b_c7_prop_${k}`, propFrame(k, 6), 6, 2]);
  for (let k = 0; k < 4; k++) out.push([`v8b_c7_prop_s_${k}`, propFrame(k, 4), 4, 2]);
  out.push(['v8b_c7_prop_stop', propStopFrame(6), 6, 2]);
  out.push(['v8b_c7_prop_s_stop', propStopFrame(4), 4, 2]);
  for (let v = 0; v < 3; v++) for (let k = 0; k < 4; k++) out.push([`v8b_c7_shard_${v}_${k}`, shardFrame(v, k), 4, 4]);
  const keep = /^v8b_c3_(smoke|soot|bigsmoke|bigsoot|fire|bigfire|spark|lamp|glow)_/;
  for (const [id, f, ax, ay] of c3Fx()) if (keep.test(id)) out.push([id.replace('v8b_c3_', 'v8b_c7_'), f, ax, ay]);
  return out;
}
