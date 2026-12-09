/**
 * Fire Sharker — Code-Painted 2× Atmosphere, Ground FX, Sea Wakes, Special FX & Sovereign L6 Enemy Bullets.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * Retains ONLY sprites still drawn at runtime with no committed sprite-pack replacement:
 *  - L0 Atmosphere & Clouds (7): `cloud_shadow_0`, `cloud_wisp_0`, `fx_l2c_sea_spray`,
 *    `fx_l2c_ember`, `fx_l2c_dust_streak`, `fx_l2c_snow_mote`, `fx_l2c_mach_cirrus`
 *  - L1 Ground/Sea FX (4): `napalm_scorch_{0,1}`, `fx_sea_wake_{0,1}`
 *  - L2 Fallback (1): `sprite_missing_placeholder` (code-painted hazard-striped box for unresolved sprite ids)
 *  - L5 Special FX (2): `fx_emp_ring`, `fx_napalm_barrage_plume`
 *  - L6 Sovereign Enemy Bullets (32): `bullet_enemy_{orb,med,diamond,needle}{,_1,_2,_3,_hc,_hc_1,_hc_2,_hc_3}`
 *    (code-painted by design per IMPLEMENTATION_PLAN_V0.8.md §5.2; UNLIT, pure-white strobing core + `#160520` rim).
 */
import {
  ENEMY,
  ENEMY_BULLET,
  FX,
  GROUND_FX,
  NAPALM_MAX_ALPHA,
  TERRAIN_S1,
  V03_LIVING,
  WEAPON,
} from '../../palette';
import { Px2x, bayer4, clamp, hash2d, type BakeOptions, type BakedSprite2x, type MaterialRamp } from './px2x';

const T = TERRAIN_S1;
const G = GROUND_FX;
const V = V03_LIVING;
const FM = WEAPON.flamer;
const WAKE_FOAM_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];
const PYRO_RAMP: MaterialRamp = [
  FX.smokeDark,
  FX.smoke,
  FX.fireDeep,
  FX.fireRed,
  FX.fireOrange,
  FX.fireYellow,
  FX.flashCream,
  FX.flashWhite,
];

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function vnoise(x: number, y: number, cell: number, period: number, seed: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const s = seed + cell * 131;
  let a: number;
  let b: number;
  let c: number;
  let d: number;
  if (period > 0) {
    const n = Math.max(1, Math.round(period / cell));
    const ix0 = mod(x0, n);
    const ix1 = mod(x0 + 1, n);
    const iy0 = mod(y0, n);
    const iy1 = mod(y0 + 1, n);
    a = hash2d(ix0, iy0, s);
    b = hash2d(ix1, iy0, s);
    c = hash2d(ix0, iy1, s);
    d = hash2d(ix1, iy1, s);
  } else {
    a = hash2d(x0, y0, s);
    b = hash2d(x0 + 1, y0, s);
    c = hash2d(x0, y0 + 1, s);
    d = hash2d(x0 + 1, y0 + 1, s);
  }
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm60(x: number, y: number, period: number, seed: number): number {
  return (
    0.5 * vnoise(x, y, 20, period, seed) +
    0.32 * vnoise(x, y, 10, period, seed) +
    0.18 * vnoise(x, y, 6, period, seed)
  );
}

function pickDither(ramp: MaterialRamp, t: number, x: number, y: number, dither = 0.28): number {
  const last = ramp.length - 1;
  if (last <= 0) return ramp[0] ?? 0;
  const pos = clamp(t, 0, 1) * last;
  const lo = Math.floor(pos);
  const hi = Math.min(last, lo + 1);
  const frac = pos - lo;
  const thr = 0.5 + (bayer4(x, y) - 0.5) * dither;
  return ramp[frac > thr ? hi : lo]!;
}

// ─────────────────────────────────────────────────────────────────────────────
// L0 — Clouds & Biome L2c Ambient Particles
// ─────────────────────────────────────────────────────────────────────────────

function evalCloudField2x(
  x: number,
  y: number,
  seed: number,
  lobes: readonly (readonly [number, number, number, number])[],
): number {
  let f = 0;
  for (let i = 0; i < lobes.length; i++) {
    const l = lobes[i]!;
    const nx = (x + 0.5 - l[0]) / l[2];
    const ny = (y + 0.5 - l[1]) / l[3];
    const d = 1 - (nx * nx + ny * ny);
    if (d > f) f = d;
  }
  return f + (vnoise(x, y, 12, 0, seed) - 0.5) * 0.42 + (vnoise(x, y, 6, 0, seed + 1) - 0.5) * 0.16;
}

const CLOUD_SHADOW_LOBES = [
  [44, 48, 36, 26],
  [76, 40, 32, 24],
  [88, 60, 28, 20],
  [56, 64, 30, 18],
] as const;

const CLOUD_WISP_LOBES = [
  [36, 52, 28, 18],
  [64, 44, 32, 20],
  [92, 52, 26, 16],
  [60, 60, 36, 14],
] as const;

function paintCloudShadow2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const l0 = CLOUD_SHADOW_LOBES[0];
  const l1 = CLOUD_SHADOW_LOBES[1];
  const l2 = CLOUD_SHADOW_LOBES[2];
  const l3 = CLOUD_SHADOW_LOBES[3];
  const invRx0 = 1 / l0[2], invRx1 = 1 / l1[2], invRx2 = 1 / l2[2], invRx3 = 1 / l3[2];
  const invRy0 = 1 / l0[3], invRy1 = 1 / l1[3], invRy2 = 1 / l2[3], invRy3 = 1 / l3[3];
  const s12 = 900 + 12 * 131;
  const s6 = 901 + 6 * 131;

  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const ny0 = (yc - l0[1]) * invRy0, ny02 = ny0 * ny0;
    const ny1 = (yc - l1[1]) * invRy1, ny12 = ny1 * ny1;
    const ny2 = (yc - l2[1]) * invRy2, ny22 = ny2 * ny2;
    const ny3 = (yc - l3[1]) * invRy3, ny32 = ny3 * ny3;
    const gy12 = y / 12, y0_12 = Math.floor(gy12), fy12 = gy12 - y0_12, sy12 = fy12 * fy12 * (3 - 2 * fy12);
    const gy6 = y / 6, y0_6 = Math.floor(gy6), fy6 = gy6 - y0_6, sy6 = fy6 * fy6 * (3 - 2 * fy6);

    for (let x = 0; x < w; x++) {
      const xc = x + 0.5;
      let f = 0;
      const nx0 = (xc - l0[0]) * invRx0, d0 = 1 - (nx0 * nx0 + ny02); if (d0 > f) f = d0;
      const nx1 = (xc - l1[0]) * invRx1, d1 = 1 - (nx1 * nx1 + ny12); if (d1 > f) f = d1;
      const nx2 = (xc - l2[0]) * invRx2, d2 = 1 - (nx2 * nx2 + ny22); if (d2 > f) f = d2;
      const nx3 = (xc - l3[0]) * invRx3, d3 = 1 - (nx3 * nx3 + ny32); if (d3 > f) f = d3;

      const gx12 = x / 12, x0_12 = Math.floor(gx12), fx12 = gx12 - x0_12, sx12 = fx12 * fx12 * (3 - 2 * fx12);
      const a12 = hash2d(x0_12, y0_12, s12), b12 = hash2d(x0_12 + 1, y0_12, s12);
      const c12 = hash2d(x0_12, y0_12 + 1, s12), e12 = hash2d(x0_12 + 1, y0_12 + 1, s12);
      const n12 = a12 + (b12 - a12) * sx12 + (c12 - a12) * sy12 + (a12 - b12 - c12 + e12) * sx12 * sy12;

      const gx6 = x / 6, x0_6 = Math.floor(gx6), fx6 = gx6 - x0_6, sx6 = fx6 * fx6 * (3 - 2 * fx6);
      const a6 = hash2d(x0_6, y0_6, s6), b6 = hash2d(x0_6 + 1, y0_6, s6);
      const c6 = hash2d(x0_6, y0_6 + 1, s6), e6 = hash2d(x0_6 + 1, y0_6 + 1, s6);
      const n6 = a6 + (b6 - a6) * sx6 + (c6 - a6) * sy6 + (a6 - b6 - c6 + e6) * sx6 * sy6;

      const v = f + (n12 - 0.5) * 0.42 + (n6 - 0.5) * 0.16;
      if (v > 0.52) px.set(x, y, T.cloudShadow, 84);
      else if (v > 0.18 && bayer4(x, y) < (v - 0.18) / 0.34) px.set(x, y, T.cloudShadow, 84);
    }
  }
}

function paintCloudWisp2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const field = new Float32Array(w * h);
  const l0 = CLOUD_WISP_LOBES[0];
  const l1 = CLOUD_WISP_LOBES[1];
  const l2 = CLOUD_WISP_LOBES[2];
  const l3 = CLOUD_WISP_LOBES[3];
  const invRx0 = 1 / l0[2], invRx1 = 1 / l1[2], invRx2 = 1 / l2[2], invRx3 = 1 / l3[2];
  const invRy0 = 1 / l0[3], invRy1 = 1 / l1[3], invRy2 = 1 / l2[3], invRy3 = 1 / l3[3];
  const s12 = 1200 + 12 * 131;
  const s6 = 1201 + 6 * 131;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const yc = y + 0.5;
    const ny0 = (yc - l0[1]) * invRy0, ny02 = ny0 * ny0;
    const ny1 = (yc - l1[1]) * invRy1, ny12 = ny1 * ny1;
    const ny2 = (yc - l2[1]) * invRy2, ny22 = ny2 * ny2;
    const ny3 = (yc - l3[1]) * invRy3, ny32 = ny3 * ny3;
    const gy12 = y / 12, y0_12 = Math.floor(gy12), fy12 = gy12 - y0_12, sy12 = fy12 * fy12 * (3 - 2 * fy12);
    const gy6 = y / 6, y0_6 = Math.floor(gy6), fy6 = gy6 - y0_6, sy6 = fy6 * fy6 * (3 - 2 * fy6);

    for (let x = 0; x < w; x++) {
      const xc = x + 0.5;
      let f = 0;
      const nx0 = (xc - l0[0]) * invRx0, d0 = 1 - (nx0 * nx0 + ny02); if (d0 > f) f = d0;
      const nx1 = (xc - l1[0]) * invRx1, d1 = 1 - (nx1 * nx1 + ny12); if (d1 > f) f = d1;
      const nx2 = (xc - l2[0]) * invRx2, d2 = 1 - (nx2 * nx2 + ny22); if (d2 > f) f = d2;
      const nx3 = (xc - l3[0]) * invRx3, d3 = 1 - (nx3 * nx3 + ny32); if (d3 > f) f = d3;

      const gx12 = x / 12, x0_12 = Math.floor(gx12), fx12 = gx12 - x0_12, sx12 = fx12 * fx12 * (3 - 2 * fx12);
      const a12 = hash2d(x0_12, y0_12, s12), b12 = hash2d(x0_12 + 1, y0_12, s12);
      const c12 = hash2d(x0_12, y0_12 + 1, s12), e12 = hash2d(x0_12 + 1, y0_12 + 1, s12);
      const n12 = a12 + (b12 - a12) * sx12 + (c12 - a12) * sy12 + (a12 - b12 - c12 + e12) * sx12 * sy12;

      const gx6 = x / 6, x0_6 = Math.floor(gx6), fx6 = gx6 - x0_6, sx6 = fx6 * fx6 * (3 - 2 * fx6);
      const a6 = hash2d(x0_6, y0_6, s6), b6 = hash2d(x0_6 + 1, y0_6, s6);
      const c6 = hash2d(x0_6, y0_6 + 1, s6), e6 = hash2d(x0_6 + 1, y0_6 + 1, s6);
      const n6 = a6 + (b6 - a6) * sx6 + (c6 - a6) * sy6 + (a6 - b6 - c6 + e6) * sx6 * sy6;

      field[row + x] = f + (n12 - 0.5) * 0.42 + (n6 - 0.5) * 0.16;
    }
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const v = field[row + x]!;
      if (v < 0.15) continue;
      const sx = x - 4;
      const sy = y - 6;
      const sv = sx >= 0 && sy >= 0 ? field[sy * w + sx]! : evalCloudField2x(sx, sy, 1200, CLOUD_WISP_LOBES);
      const c = sv < 0.32 ? T.cloudWispShade : T.cloudWisp;
      if (v > 0.56) px.set(x, y, c, 120);
      else if (bayer4(x, y) < (v - 0.15) / 0.41) px.set(x, y, c, 72);
    }
  }
}

function paintL2cSeaSpray2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.48);
      const dy = (y + 0.5 - cy) / (h * 0.42);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const n = hash2d(x >> 1, y >> 1, 19);
      const a = Math.round((1 - d) * (130 + n * 75));
      if (a < 28) continue;
      const hex = d < 0.35 ? V.geyserFoam : V.geyserMid;
      px.set(x, y, hex, a);
    }
  }
}

function paintL2cEmber2x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > 5.2) continue;
      if (d < 1.8) px.set(x, y, FM.hot, 240);
      else if (d < 3.4) px.set(x, y, FM.core, 190);
      else px.set(x, y, FM.mid, 110);
    }
  }
}

function paintL2cDustStreak2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.49);
      const dy = (y + 0.5 - cy + Math.sin(x * 0.14) * 1.4) / (h * 0.34);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const a = Math.round((1 - d) * 155);
      if (a < 24) continue;
      px.set(x, y, d < 0.4 ? ENEMY.tanLight : ENEMY.tan, a);
    }
  }
}

function paintL2cSnowMote2x(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  px.line(2, 2, 13, 13, T.cloudWispShade, 165, 2);
  px.line(13, 2, 2, 13, T.cloudWispShade, 165, 2);
  px.line(cx, 1, cx, 14, T.cloudWisp, 210, 2);
  px.line(1, cy, 14, cy, T.cloudWisp, 210, 2);
  px.rect(6, 6, 4, 4, T.cloudWisp, 235);
}

function paintL2cMachCirrus2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w * 0.5) / (w * 0.49);
      const dy = (y + 0.5 - cy + Math.sin(x * 0.09) * 1.8) / (h * 0.36);
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const a = Math.round((1 - d) * 165);
      if (a < 22) continue;
      px.set(x, y, d < 0.35 ? T.cloudWisp : T.cloudWispShade, a);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L1 — Napalm Scorch & Naval Sea Wakes
// ─────────────────────────────────────────────────────────────────────────────

/** Napalm scorch (`48×48`, strictly `alpha <= 178`, `S <= 0.45, V <= 0.35`). */
function paintNapalmScorch2x(px: Px2x, seed: number): void {
  const maxA = Math.floor(NAPALM_MAX_ALPHA * 255); // 178
  const c = px.w * 0.5;
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.sqrt((x + 0.5 - c) * (x + 0.5 - c) + (y + 0.5 - c) * (y + 0.5 - c)) / (c - 1.0);
      const field = 1 - d + (fbm60(x, y, 0, seed) - 0.5) * 0.78;
      if (field > 0.44 && hash2d(x >> 1, y >> 1, seed + 9) < 0.045) {
        px.set(x, y, G.scorchEmber, maxA);
      } else if (field > 0.5) {
        px.set(x, y, G.scorchCore, maxA);
      } else if (field > 0.3) {
        px.set(x, y, G.scorch, maxA - 12);
      } else if (field > 0.12 && bayer4(x, y) < (field - 0.12) / 0.18) {
        px.set(x, y, G.scorchAsh, maxA - 34);
      }
    }
  }
}

function paintSeaWake2x(px: Px2x, frame: 0 | 1): void {
  const cx = 21.5;
  const phase = frame * 3;
  for (let y = 0; y < 20; y++) {
    const spread = 5 + y * 0.82;
    for (let x = 0; x < 44; x++) {
      const dx = Math.abs(x - cx);
      const distToArm = Math.abs(dx - spread);
      const wave = Math.sin((y + phase) * 0.75 + dx * 0.35);
      if (distToArm < 2.6) {
        const t = 1 - distToArm / 2.6;
        const alpha = Math.round(t * (1 - y / 22) * (175 + wave * 35));
        if (alpha > 20) {
          const hex = distToArm < 1.1 ? WAKE_FOAM_RAMP[2]! : distToArm < 1.9 ? WAKE_FOAM_RAMP[1]! : WAKE_FOAM_RAMP[0]!;
          px.set(x, y, hex, alpha, 0.25);
        }
      } else if (dx < spread - 2 && ((y + phase) % 6) < 2 && hash2d(x, y, 210 + frame) > 0.68) {
        px.set(x, y, WAKE_FOAM_RAMP[0]!, Math.round((1 - y / 21) * 110), 0.2);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Special FX (`fx_emp_ring`, `fx_napalm_barrage_plume`)
// ─────────────────────────────────────────────────────────────────────────────

function paintEmpRing2x(px: Px2x): void {
  const c = px.w * 0.5;
  const minD2 = 37.6 * 37.6;
  const maxD2 = 63.4 * 63.4;
  for (let y = 0; y < px.h; y++) {
    const dy = y + 0.5 - c;
    const dy2 = dy * dy;
    if (dy2 > maxD2) continue;
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - c;
      const d2 = dx * dx + dy2;
      if (d2 < minD2 || d2 > maxD2) continue;
      const d = Math.sqrt(d2);
      const ang = Math.atan2(dy, dx);
      const jag = Math.sin(ang * 16) * 1.4 + Math.cos(ang * 9) * 0.9;
      const u = d - (56.0 + jag);
      if (u >= 5.0 || u <= -16) continue;
      if (Math.abs(u) < 1.9) {
        px.set(x, y, FX.flashWhite, 255);
        px.setEmissive(x, y, FX.flashWhite, 255);
      } else if (Math.abs(u) < 4.4) {
        const col = u > 0 ? WEAPON.spread.bright : WEAPON.spread.core;
        px.set(x, y, col, 236);
        px.setEmissive(x, y, col, 210);
      } else if (u < 0 && bayer4(x, y) < (1 + u / 16) * 0.42) {
        px.set(x, y, V.arcOuter, 125);
      }
    }
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const r0 = 51;
    const r1 = 60;
    const x0 = Math.round(c + Math.cos(a - 0.08) * r0);
    const y0 = Math.round(c + Math.sin(a - 0.08) * r0);
    const x1 = Math.round(c + Math.cos(a + 0.06) * r1);
    const y1 = Math.round(c + Math.sin(a + 0.06) * r1);
    px.line(x0, y0, x1, y1, V.arcCore, 240, 2);
  }
}

function paintNapalmBarragePlume2x(px: Px2x): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const cy = h * 0.54;
  const maxR = 21;

  const lobes: readonly (readonly [number, number, number, number])[] = [
    [cx, cy, 11.5, 0.36],
    [cx - 8, cy + 4, 8.5, 0.14],
    [cx + 8, cy + 4, 8.5, 0.14],
    [cx - 5, cy - 8, 8.0, 0.22],
    [cx + 5, cy - 7, 8.2, 0.2],
    [cx, cy - 12, 6.4, 0.18],
    [cx - 11, cy - 2, 6.2, 0.05],
    [cx + 11, cy - 1, 6.2, 0.05],
  ];

  const invMaxR = 1 / maxR;
  const lobeLen = lobes.length;
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5;
    const dyC = yc - cy;
    const dyC2 = dyC * dyC;
    for (let x = 0; x < w; x++) {
      const xc = x + 0.5;
      const dxC = xc - cx;
      const dCenter = Math.sqrt(dxC * dxC + dyC2);
      const turb = (vnoise(x, y, 6, 0, 741) - 0.5) * 0.32;
      const turbScale = 1 + turb;
      let bestCover = -1;
      let bestHeat = 0;
      const centerHeat = (1 - dCenter * invMaxR) * 0.45;
      for (let li = 0; li < lobeLen; li++) {
        const lobe = lobes[li]!;
        const effR = lobe[2] * turbScale;
        const ldx = xc - lobe[0];
        const ldy = yc - lobe[1];
        const lDist2 = ldx * ldx + ldy * ldy;
        if (lDist2 > effR * effR) continue;
        const lDist = Math.sqrt(lDist2);
        const cover = 1 - lDist / (effR > 1 ? effR : 1);
        if (cover > bestCover) {
          bestCover = cover;
          bestHeat = cover * 0.72 + centerHeat + lobe[3];
        }
      }
      if (bestCover < 0) continue;
      const col = bestCover < 0.14 && bestHeat < 0.52 ? FX.fireDeep : pickDither(PYRO_RAMP, bestHeat, x, y, 0.24);
      const alpha = bestCover < 0.18 ? 225 : 255;
      px.set(x, y, col, alpha);
      if (col === FX.flashWhite || col === FX.flashCream || col === FX.fireYellow) {
        px.setEmissive(x, y, col, col === FX.flashWhite ? 255 : 210);
      }
    }
  }
  for (let k = 0; k < 8; k++) {
    const sx = Math.round(cx + (hash2d(k, 1, 742) - 0.5) * 32);
    const sy = Math.round(6 + hash2d(k, 2, 742) * 14);
    const sc = (k & 1) === 0 ? FX.spark : FX.fireOrange;
    px.rect(sx, sy, 2, 2, sc, 240);
    px.setEmissive(sx, sy, sc, 210);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L6 — Sovereign UNLIT 2× Enemy Bullets (4-frame strobe + crisp 1-logical-px dark rim)
// ─────────────────────────────────────────────────────────────────────────────

type BulletShape = 'orb' | 'med' | 'diamond' | 'needle';
type BulletAnimFrame = 0 | 1 | 2 | 3;

const BULLET_CORE_STROBE: readonly [number, number, number, number] = [1.0, 1.14, 1.24, 1.1];

function paintEnemyBullet2x(px: Px2x, shape: BulletShape, outlinePx: 2 | 4, frame: BulletAnimFrame = 0): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const rx = cx - outlinePx;
  const ry = cy - outlinePx;

  const evalDist = (x: number, y: number): number => {
    const dx = Math.abs(x + 0.5 - cx) / rx;
    const dy = Math.abs(y + 0.5 - cy) / ry;
    if (shape === 'orb' || shape === 'med') return Math.hypot(dx, dy);
    if (shape === 'diamond') return dx + dy;
    return dx + dy * dy;
  };

  const baseCore = shape === 'orb' ? 0.44 : shape === 'med' ? 0.42 : 0.48;
  const coreThresh = baseCore * BULLET_CORE_STROBE[frame];
  const petalPhase = frame * (Math.PI / 4);

  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = evalDist(x, y);
      if (d > 1.02) continue;
      if (d <= coreThresh) {
        px.set(x, y, ENEMY_BULLET.core, 255);
      } else {
        let bodyCutoff: number;
        if (shape === 'needle') {
          const wave = Math.sin(((y + 0.5) / px.h) * Math.PI * 2 - frame * (Math.PI / 2));
          bodyCutoff = 0.74 + wave * 0.14;
        } else {
          const ang = Math.atan2(y + 0.5 - cy, x + 0.5 - cx);
          const petal = Math.cos(ang * 4 - petalPhase);
          bodyCutoff = (shape === 'med' ? 0.72 : 0.76) + petal * (shape === 'med' ? 0.14 : 0.11);
        }
        px.set(x, y, d <= bodyCutoff ? ENEMY_BULLET.body : ENEMY_BULLET.outerGlow, 255);
      }
    }
  }

  for (let pass = 0; pass < outlinePx; pass++) {
    px.outline(ENEMY_BULLET.outline, 1, true);
  }
}

const HAZARD_BORDER = 0x141820;
const HAZARD_DARK = 0x202632;
const HAZARD_STRIPE = 0xd8a020;

/** Code-painted 16×16 logical (32×32 @ 2×) hazard-striped fallback box for unresolved sprite ids. */
function paintMissingSpritePlaceholder2x(px: Px2x): void {
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const border = x < 2 || x >= px.w - 2 || y < 2 || y >= px.h - 2;
      if (border) {
        px.set(x, y, HAZARD_BORDER, 255);
      } else {
        const stripe = (((x + y) >> 2) & 1) === 0;
        px.set(x, y, stripe ? HAZARD_STRIPE : HAZARD_DARK, 255);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Entrypoint
// ─────────────────────────────────────────────────────────────────────────────

function bake(
  out: Map<string, BakedSprite2x>,
  id: string,
  w: number,
  h: number,
  layer: BakedSprite2x['layer'],
  paint: (px: Px2x) => void,
  opts?: { readonly anchorX?: number; readonly anchorY?: number; readonly includeNormals?: boolean },
  globalOpts?: BakeOptions,
): void {
  if (globalOpts?.onlyIds && !globalOpts.onlyIds.has(id)) return;
  if (globalOpts?.excludeIds?.has(id)) return;
  const ax = opts?.anchorX ?? 0.5;
  const ay = opts?.anchorY ?? 0.5;
  const normals = globalOpts?.includeNormals === false ? false : (opts?.includeNormals ?? true);
  const px = new Px2x(w, h, normals);
  paint(px);
  out.set(id, px.finalize(id, layer, ax, ay, 2, normals));
}

export function bakeTerrainAndFxSprites2x(globalOpts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  const unlit = { includeNormals: false } as const;

  // L0 — Clouds & Biome L2c Ambient Particles
  bake(out, 'cloud_shadow_0', 128, 96, 'L0_Terrain', paintCloudShadow2x, unlit, globalOpts);
  bake(out, 'cloud_wisp_0', 128, 96, 'L0_Terrain', paintCloudWisp2x, unlit, globalOpts);
  bake(out, 'fx_l2c_sea_spray', 32, 16, 'L0_Terrain', paintL2cSeaSpray2x, unlit, globalOpts);
  bake(out, 'fx_l2c_ember', 12, 12, 'L0_Terrain', paintL2cEmber2x, unlit, globalOpts);
  bake(out, 'fx_l2c_dust_streak', 48, 12, 'L0_Terrain', paintL2cDustStreak2x, unlit, globalOpts);
  bake(out, 'fx_l2c_snow_mote', 16, 16, 'L0_Terrain', paintL2cSnowMote2x, unlit, globalOpts);
  bake(out, 'fx_l2c_mach_cirrus', 64, 20, 'L0_Terrain', paintL2cMachCirrus2x, unlit, globalOpts);

  // L1 — Napalm scorch decals & Naval sea wakes
  bake(out, 'napalm_scorch_0', 48, 48, 'L1_GroundFX', (px) => paintNapalmScorch2x(px, 21), unlit, globalOpts);
  bake(out, 'napalm_scorch_1', 48, 48, 'L1_GroundFX', (px) => paintNapalmScorch2x(px, 22), unlit, globalOpts);
  bake(out, 'fx_sea_wake_0', 44, 20, 'L1_GroundFX', (px) => paintSeaWake2x(px, 0), { anchorX: 0.5, anchorY: 0.85 }, globalOpts);
  bake(out, 'fx_sea_wake_1', 44, 20, 'L1_GroundFX', (px) => paintSeaWake2x(px, 1), { anchorX: 0.5, anchorY: 0.85 }, globalOpts);

  // L2 — Missing-sprite hazard-striped fallback placeholder (16×16 logical @ 2×)
  bake(out, 'sprite_missing_placeholder', 32, 32, 'L2_GroundUnits', paintMissingSpritePlaceholder2x, unlit, globalOpts);

  // L5 — Special FX
  bake(out, 'fx_emp_ring', 128, 128, 'L5_ExplosionsPickups', paintEmpRing2x, undefined, globalOpts);
  bake(out, 'fx_napalm_barrage_plume', 48, 48, 'L5_ExplosionsPickups', paintNapalmBarragePlume2x, undefined, globalOpts);

  // L6 — Sovereign UNLIT 2× Enemy Bullets (32 sprites)
  const bulletSpecs: readonly (readonly [BulletShape, number, number, number, number])[] = [
    ['orb', 16, 16, 20, 20],
    ['med', 20, 20, 24, 24],
    ['diamond', 20, 20, 24, 24],
    ['needle', 12, 24, 16, 28],
  ];
  for (const [shape, w, h, hcW, hcH] of bulletSpecs) {
    for (const f of [0, 1, 2, 3] as const) {
      const suffix = f === 0 ? '' : `_${f}`;
      bake(out, `bullet_enemy_${shape}${suffix}`, w, h, 'L6_EnemyBullets', (px) => paintEnemyBullet2x(px, shape, 2, f), unlit, globalOpts);
      bake(out, `bullet_enemy_${shape}_hc${suffix}`, hcW, hcH, 'L6_EnemyBullets', (px) => paintEnemyBullet2x(px, shape, 4, f), unlit, globalOpts);
    }
  }

  return out;
}
