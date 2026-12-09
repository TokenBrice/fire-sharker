// `boss_s3_rail_fortress` damage (v0.8 k3): the furnace rim-light pass on the hull (bevels facing the furnace, the
// crucibles and the vents catch hot light), cumulative hull damage overlays (shell holes with lit torn lips, scorch,
// soot blown lower-right; the crucibles crack and spill slag across the deck; tier 3 cracks glow from inside), and the
// final wreck: the engine derailed and slewed off the rails, its boiler burst open in peeled plates, both stacks
// toppled, the crucibles tipped, everything scorched, the furnace still glowing.

import { box, ngon, prism, rotZ, type Mesh, type P2, type V3 } from '../../mesh.ts';
import { RAMPS, type Frame, type RenderSpec } from '../../render.ts';
import { CRUCIBLES, FURNACE_Z, SOCKETS, STACKS, TURRET_IDS, VENTS, WHEEL_R, WHEEL_X, hullMesh } from './hull.ts';
import { AM, AM_HOT, AM_LT, IR, IR_DK, IR_LT, O, RU, alphaAt, blank, hash, rampAt, setPx, shift } from './lib.ts';
import { coreMesh, pitMesh } from './parts.ts';

/** Damage spots (screen px from the boss origin): [x, y, radius, tier]. Runtime fires use the same table. */
export const DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-40, 40, 6, 1], [30, -64, 6, 1], [10, 58, 6, 1],
  [-22, -62, 7, 2], [40, 8, 7, 2], [-38, -4, 7, 2], [22, 78, 6, 2],
  [-6, 44, 9, 3], [2, -42, 7, 3], [-44, 58, 7, 3], [44, 46, 7, 3], [-48, -38, 7, 3],
];
/** Crucibles crack and spill at these tiers (index matches CRUCIBLES). */
export const CRUCIBLE_CRACK_TIER = [2, 3] as const;

// ── Furnace rim light ─────────────────────────────────────────────────────────────────────────────────────────────

/** Glow sources [x, y, inner radius, reach] (screen px from the boss origin). */
export const RIM_SOURCES: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 19, 16],
  ...CRUCIBLES.map(([x, y, r]) => [x, y, r, 12] as const),
  ...VENTS.map(([x, y]) => [x, y, 3, 7] as const),
];

const lum = (f: Frame, x: number, y: number): number => {
  if (!alphaAt(f, x, y)) return -1;
  const i = (y * f.w + x) * 4;
  return 0.299 * f.rgba[i]! + 0.587 * f.rgba[i + 1]! + 0.114 * f.rgba[i + 2]!;
};

/** Edges of iron / rust that face a glow source (their neighbour toward it is darker) catch a hot rim. */
export function paintRims(f: Frame, ax: number, ay: number): void {
  const src = Uint8Array.from(f.rgba);
  const look: Frame = { ...f, rgba: src };
  for (const [sx, sy, r0, reach] of RIM_SOURCES) {
    const cx = ax + sx, cy = ay + sy;
    for (let y = Math.floor(cy - r0 - reach); y <= cy + r0 + reach; y++) for (let x = Math.floor(cx - r0 - reach); x <= cx + r0 + reach; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r0 - 1 || d > r0 + reach) continue;
      const here = rampAt(look, x, y);
      if (!here || (here[0] !== 'foundry_iron' && here[0] !== 'rust')) continue;
      const nx = Math.round(x + (cx - x) / Math.max(1, d)), ny = Math.round(y + (cy - y) / Math.max(1, d));
      const ln = lum(look, nx, ny), lh = lum(look, x, y);
      if (ln >= 0 && ln >= lh - 6) continue;
      const near = 1 - (d - r0) / reach;
      if (hash(x, y, 77) > 0.35 + near * 0.65) continue;
      if (here[0] === 'rust') setPx(f, x, y, 'rust', near > 0.5 ? 4 : 3);
      else setPx(f, x, y, 'rust', near > 0.6 ? 3 : 2);
    }
  }
}

// ── Damage overlays ───────────────────────────────────────────────────────────────────────────────────────────────

/** Overlay holding only the pixels that tier `tier` damage changes on `hull` (cumulative over lower tiers). */
export function paintDamage(hull: Frame, tier: 1 | 2 | 3, ax: number, ay: number): Frame {
  const work: Frame = { ...hull, rgba: Uint8Array.from(hull.rgba) };
  for (const [i, [sx, sy, r, t]] of DAMAGE_SPOTS.entries()) {
    if (t > tier) continue;
    const cx = ax + sx, cy = ay + sy;
    const R = r + 3;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const src = rampAt(hull, x, y);
      if (!src) continue;
      const [name, tone] = src;
      const d = Math.hypot(x - cx, (y - cy) * 1.1) + (hash(x, y, t) - 0.5) * 3.2;
      const holeR = t === 1 ? r * 0.36 : r * 0.62;
      if (d < holeR) {
        const lip = Math.hypot(x - cx + 1, (y - cy + 1) * 1.1) + (hash(x, y, t) - 0.5) * 3.2 > holeR - 1.3;
        if (lip && x <= cx + 1 && y <= cy + 1) setPx(work, x, y, 'rust', 4);
        else if (lip) setPx(work, x, y, 'foundry_iron', 0);
        else if (tier >= 2 && hash(x, y, 9) < (tier >= 3 ? 0.5 : 0.22)) setPx(work, x, y, 'core_amber', hash(x, y, 4) < 0.5 ? 2 : 3);
        else setPx(work, x, y, 'foundry_iron', 0);
      } else if (d < r) {
        setPx(work, x, y, name === 'core_amber' ? 'core_amber' : 'foundry_iron', name === 'core_amber' ? Math.max(0, tone - 2) : Math.max(0, Math.min(tone, 2) - 1));
      } else if (d < R && hash(x, y, 7) < 0.5 && (x - cx) + (y - cy) > 0) {
        if (name !== 'core_amber') setPx(work, x, y, 'foundry_iron', Math.max(0, Math.min(tone, 2) - 1));
      }
    }
    // jagged cracks out of the larger holes; at tier 3 they glow from inside
    if (t >= 2) crack(work, hull, cx, cy, r, i, tier, t === 3 ? 4 : 3);
  }
  // cracked crucibles: split walls glowing, slag spilling over the rim and across the deck to the lower right
  CRUCIBLES.forEach(([x, y, r], ci) => {
    if (tier < CRUCIBLE_CRACK_TIER[ci]!) return;
    const cx = ax + x, cy = ay + y - 10;
    crack(work, hull, cx + r * 0.6, cy + r * 0.5, r * 0.8, 40 + ci, 3, 4);
    spill(work, hull, cx + r * 0.7, cy + r * 0.7, ci, tier >= 3 ? 26 : 16);
  });
  if (tier >= 3) spill(work, hull, ax + 2, ay + 22, 7, 14); // the furnace cracks: slag runs down the boiler
  const out = blank(hull.w, hull.h);
  for (let i = 0; i < hull.w * hull.h; i++) {
    const o = i * 4;
    if (!hull.rgba[o + 3]) continue;
    if (work.rgba[o] !== hull.rgba[o] || work.rgba[o + 1] !== hull.rgba[o + 1] || work.rgba[o + 2] !== hull.rgba[o + 2]) out.rgba.set(work.rgba.subarray(o, o + 4), o);
  }
  return out;
}

function crack(work: Frame, hull: Frame, cx: number, cy: number, r: number, seed: number, tier: number, n: number): void {
  for (let k = 0; k < n; k++) {
    let a = hash(seed, k, 61) * Math.PI * 2, x = cx, y = cy;
    const len = r * (1.3 + hash(seed, k, 62));
    for (let s = 0; s < len; s++) {
      a += (hash(seed * 7 + k, s, 63) - 0.5) * 0.9;
      x += Math.cos(a); y += Math.sin(a);
      const px = Math.round(x), py = Math.round(y);
      const here = rampAt(hull, px, py);
      if (!here || here[0] === 'core_amber') continue;
      const glow = tier >= 3 && s < len * 0.7 && hash(px, py, 64) < 0.7;
      setPx(work, px, py, glow ? 'core_amber' : 'foundry_iron', glow ? 3 : 0);
      const lip = rampAt(hull, px - 1, py - 1);
      if (lip && lip[0] !== 'core_amber' && hash(px, py, 65) < 0.45) setPx(work, px - 1, py - 1, 'rust', 3);
    }
  }
}

/** A tongue of slag running from (x, y) toward the lower right, `len` px, widening, hot core and crusting edges. */
function spill(work: Frame, hull: Frame, x0: number, y0: number, seed: number, len: number): void {
  let x = x0, y = y0, a = 0.9 + (hash(seed, 1, 66) - 0.5) * 0.6;
  for (let s = 0; s < len; s++) {
    a += (hash(seed, s, 67) - 0.5) * 0.5;
    x += Math.cos(a) * 0.9; y += Math.sin(a) * 0.9;
    const w = 1 + Math.min(2.4, s * 0.12);
    for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) {
      const d = Math.hypot(ox, oy);
      if (d > w) continue;
      const px = Math.round(x + ox), py = Math.round(y + oy);
      if (!rampAt(hull, px, py)) continue;
      setPx(work, px, py, 'core_amber', d < w - 1 ? (s < len * 0.5 ? 4 : 3) : 1);
    }
  }
}

// ── Wreck ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function subdivide(mesh: Mesh): Mesh {
  const all: Mesh = [];
  const split = (t: Mesh[number], depth: number): void => {
    const [a, b, c] = t.p;
    const e = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (depth > 7 || Math.max(e(a, b), e(b, c), e(c, a)) < 5) { all.push(t); return; }
    const mid = (p: V3, q: V3): V3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const p of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as [V3, V3, V3][]) split({ mat: t.mat, bias: t.bias, p }, depth + 1);
  };
  for (const t of mesh) split({ mat: t.mat, bias: t.bias, p: t.p }, 0);
  return all;
}

const scrY = (p: V3) => p[1] - p[2] * O;
const isStack = (t: Mesh[number]) => t.p.some((p) => p[2] > 31) && t.p.every((p) => p[2] >= 29.9 && STACKS.some(([sx, sy, r]) => Math.hypot(p[0] - sx, scrY(p) - sy) < r + 4 + (p[2] < 40 ? 12 : 0)));
const isBoiler = (t: Mesh[number]) => {
  const c = t.p.reduce((s, p) => [s[0] + p[0] / 3, s[1] + scrY(p) / 3, s[2] + p[2] / 3], [0, 0, 0]);
  return Math.abs(c[0]) < 15 && c[1] > 24 && c[1] < 66 && c[2] > 24;
};

export function wreckMesh(): Mesh {
  const base = hullMesh('A');
  const body = subdivide(base.filter((t) => !isStack(t) && !isBoiler(t)));
  const out: Mesh = [];
  // the whole engine slewed and derailed: rotated, shifted west-south, its west side dropped (tilt), scorched
  const slew = -0.17, dropW = 0.13;
  const place = (p: V3): V3 => {
    const sy = scrY(p);
    let z = p[2] - Math.max(0, -p[0]) * dropW - 3;
    if (Math.hypot(p[0], sy) < 22 && z > 16) z -= 3; // the furnace sags
    z = Math.max(0, z);
    const c = Math.cos(slew), s = Math.sin(slew);
    const rx = p[0] * c - sy * s - 9, ry = p[0] * s + sy * c + 6;
    return [rx, ry + z * O, z];
  };
  for (const t of body) {
    const amber = t.mat === 'core_amber';
    out.push({ mat: t.mat, bias: amber ? -1 : Math.min(0, t.bias) - 1, p: t.p.map(place) as [V3, V3, V3] });
  }
  // the burst boiler: torn barrel stub, peeled plates curling outward, the glowing interior
  const B: Mesh = [];
  B.push(...prism(ngon(0, 44 + 26 * O, 12, 18, 14, 0.2), 10, 24, { ...IR_DK, topScale: 0.9 }));
  B.push(...prism(ngon(0, 44 + 24.2 * O, 8.5, 13, 12, 0.3), 24, 24.4, { ...AM }));
  B.push(...prism(ngon(-1, 42 + 24.6 * O, 4.5, 7, 10, 0.3), 24.4, 24.8, { ...AM_HOT }));
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.4;
    const px = Math.cos(a) * 13, py = Math.sin(a) * 19;
    B.push(...rotZ(box(-3.5, 0, 3.5, 10, 18, 21, k % 2 ? IR : RU), a - Math.PI / 2, 0, 0).map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [x + px, y + py + 44 + 20 * O, z + (k % 3) * 1.5]) as [V3, V3, V3] })));
  }
  for (const t of B) out.push({ ...t, p: t.p.map((p) => place([p[0], p[1] + 0, p[2]])) as [V3, V3, V3] });
  // both stacks toppled: lying across the smelter toward the east and south-east
  STACKS.forEach(([sx, sy, r], i) => {
    // fallen off the smelter roof and hanging out over the flanks (west one forward, east one aft)
    const len = r > 7 ? 46 : 36;
    const st: Mesh = [];
    st.push(...box(0, -r, len, r, 0, r * 1.5, IR));
    st.push(...box(len * 0.35, -r - 0.8, len * 0.35 + 3, r + 0.8, 0, r * 1.5 + 0.6, RU));
    st.push(...box(len - 4, -r - 1.5, len, r + 1.5, 0, 1.5 + r * 1.5, IR_LT));
    const rot = i === 0 ? Math.PI - 0.5 : -0.45;
    const zb = 22 - i * 4;
    for (const t of rotZ(st, rot)) out.push({ ...t, p: t.p.map(([x, y, z]) => place([x + sx, y + sy + 30 * O + (z + zb) * O, z + zb])) as [V3, V3, V3], bias: t.mat === 'rust' ? 0 : -1 });
  });
  // the turret sockets are burning pits; the furnace lies open and glowing
  TURRET_IDS.forEach((id, i) => {
    const [sx, sy] = SOCKETS.turrets[id];
    for (const t of shift(pitMesh((i & 1) as 0 | 1), sx, sy + 23 * O, 20)) out.push({ ...t, p: t.p.map(place) as [V3, V3, V3] });
  });
  for (const t of shift(coreMesh('bay'), 0, -FURNACE_Z * O, -2)) out.push({ ...t, p: t.p.map((p) => place([p[0], p[1] + FURNACE_Z * O, p[2]])) as [V3, V3, V3] });
  // two drive wheels torn off, lying flat on the west side
  for (const [wx, wy, a] of [[-WHEEL_X - 12, 30, 0.3], [-WHEEL_X - 4, -40, -0.5]] as const) {
    const w: Mesh = [];
    w.push(...prism(ngon(0, 0, WHEEL_R, WHEEL_R * 0.92, 18, a), 0, 3, { mat: 'foundry_iron', bias: 1, topScale: 0.98 }));
    w.push(...prism(ngon(0, 0, WHEEL_R - 2.4, (WHEEL_R - 2.4) * 0.92, 16, a), 3, 3.3, { ...IR_DK }));
    w.push(...prism(ngon(0, 0, 2.6, 2.6, 8, a), 3.3, 4.4, { mat: 'brass_bronze' }));
    out.push(...shift(w, wx, wy + 3 * O, 0));
  }
  return out;
}

/** Centred on the boss origin (the hulk is drawn whole, see `hulkWhole` in the visual spec). */
export const WRECK_SPEC: RenderSpec = {
  w: 216, h: 220, ax: 108, ay: 116, coverage: 7, edgeStep: 0.8, oblique: O, shadowReach: 200, contrast: 'punchy', maxColours: 30,
  noCrease: ['core_amber'],
};

/** Post pass on the rendered wreck: embers and slag glowing along the burst boiler, the furnace and the tipped crucibles. */
export function finishWreck(f: Frame, ax: number, ay: number): void {
  const solid = (x: number, y: number) => alphaAt(f, x, y);
  const pts: readonly (readonly [number, number, number])[] = [[6, 44, 14], [-2, 4, 12], [-40, -54, 10], [32, -60, 9]];
  for (const [j, [px, py, r]] of pts.entries()) {
    for (let i = 0; i < 26; i++) {
      const a = hash(i, j, 41) * Math.PI * 2, d = hash(i, j, 42) * r;
      const x = Math.round(ax + px + Math.cos(a) * d), y = Math.round(ay + py + Math.sin(a) * d * 0.8);
      if (!solid(x, y)) continue;
      setPx(f, x, y, 'core_amber', hash(i, j, 43) < 0.4 ? 3 : 2);
      if (solid(x + 1, y) && hash(i, j, 44) < 0.5) setPx(f, x + 1, y, 'core_amber', 2);
    }
  }
}

export const IRON_RAMP = RAMPS.foundry_iron;
export { IR, IR_LT, RU, AM_LT, type P2 };
