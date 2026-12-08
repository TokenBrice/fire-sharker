/**
 * Fire Sharker v0.3 — Native 2× Hi-Bit Terrain, Husks, Freight Train, Pyro/Water/Debris VFX,
 * Pickups, Sovereign `L6` Bullets & `L7/L8` HUD Bakery (`terrainAndFx.ts`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * Palette Law & Craft Invariants:
 *  - Every non-`L6` pixel obeys the Toaplan Palette Law (0 forbidden-band hits raw + all 4 CVD/HC matrices).
 *  - All 8 `tile_s1_*` tiles (`60×60`, `anchor: [0, 0]`) strictly obey `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`).
 *  - `napalm_scorch_{0,1}` (`48×48`) keep every pixel `alpha <= 178` (`NAPALM_MAX_ALPHA` 0.70), `S <= 0.45, V <= 0.35`.
 *  - `fx_water_geyser_{0..3}` and `fx_steam_jet_{0..2}` use muted cyan-grey / cool grey ramps (NEVER `#ffffff`).
 *  - All 6 sovereign `L6_EnemyBullets` are UNLIT (`normalRgba === undefined`, `emissiveRgba === undefined`)
 *    with razor-sharp pure-white cores (`>= 16` px), blazing `ENEMY_BULLET` magenta bodies (`>= 32` px),
 *    and crisp 2 px (`_hc` 4 px) `#160520` outlines (`_hc` dark px `> base + 32`).
 *  - `hitbox_p1` & `hitbox_p2` (`12×12`) carry an EXACT `8×8 = 64` pure-white `#ffffff` center core.
 */
import {
  ENEMY,
  ENEMY_BULLET,
  FX,
  GROUND_FX,
  HUD,
  NAPALM_MAX_ALPHA,
  PICKUP,
  PLAYER,
  POWER,
  RENDER_TILE_SIZE,
  TERRAIN_S1,
  V03_LIVING,
  WEAPON,
} from '../../palette';
import { Px2x, bayer4, clamp, hash2d, type BakeOptions, type BakedSprite2x, type MaterialRamp, type Pt2 } from './px2x';

const T = TERRAIN_S1;
const G = GROUND_FX;
const E = ENEMY;
const V = V03_LIVING;
const TS = RENDER_TILE_SIZE; // 60 px native 2× tile

const LX = -0.56;
const LY = -0.68;
const LZ = 0.4737;
const L_LEN = Math.hypot(LX, LY, LZ);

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

/** 2× Tile-friendly fBm in `[0, 1]` (cells 20/10/6 all divide the 60 px tile cleanly). */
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

function setWrap(px: Px2x, x: number, y: number, hex: number, hVal = 0.5): void {
  px.set(mod(Math.round(x), px.w), mod(Math.round(y), px.h), hex, 255, hVal);
}

// ─────────────────────────────────────────────────────────────────────────────
// L0 — 2× Sector 1 Terrain Fallback Tiles (60×60, anchor [0, 0], S<=0.45, V<=0.48)
// ─────────────────────────────────────────────────────────────────────────────

const TURF_RAMP: MaterialRamp = [T.grassDeep, T.grassDark, T.grassMid, T.grassLight, T.grassHi];
const FOREST_RAMP: MaterialRamp = [T.forestDeep, T.forestMid, T.forestCanopy, T.forestHi, T.forestTip];
const ROCK_RAMP: MaterialRamp = [T.rockDark, T.rock, T.rockLight, T.rockHi];
const DIRT_RAMP: MaterialRamp = [T.dirtDark, T.mud, T.dirt, T.dirtLight];
const TARMAC_RAMP: MaterialRamp = [T.tarmacDark, T.tarmac, T.tarmacLight];
const WATER_RAMP: MaterialRamp = [T.waterLight, T.waterMid, T.water, T.waterDeep];

function paintTurf2x(px: Px2x, seed: number): void {
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const n = fbm60(x, y, TS, seed);
      const grain = (hash2d(x, y, seed + 7) - 0.5) * 0.16;
      const val = 0.14 + n * 0.72 + grain;
      px.set(x, y, pickDither(TURF_RAMP, val, x, y), 255, 0.25 + n * 0.25);
    }
  }
  // 2× layered grass blade tufts with sunlit crown & shadowed roots
  for (let k = 0; k < 34; k++) {
    const tx = Math.floor(hash2d(k, 1, seed) * TS);
    const ty = Math.floor(hash2d(k, 2, seed) * TS);
    setWrap(px, tx, ty, T.grassHi, 0.58);
    setWrap(px, tx - 1, ty + 1, T.grassLight, 0.5);
    setWrap(px, tx + 1, ty + 1, T.grassLight, 0.5);
    setWrap(px, tx, ty + 1, T.grassMid, 0.45);
    setWrap(px, tx, ty + 2, T.grassDeep, 0.28);
    setWrap(px, tx + 1, ty + 2, T.grassDeep, 0.28);
  }
  // Subtle dark soil pebbles
  for (let k = 0; k < 22; k++) {
    const sx = Math.floor(hash2d(k, 5, seed) * TS);
    const sy = Math.floor(hash2d(k, 6, seed) * TS);
    setWrap(px, sx, sy, T.dirtDark, 0.22);
    if ((k & 1) === 0) setWrap(px, sx + 1, sy, T.mud, 0.24);
  }
}

function paintForest2x(px: Px2x, seed: number): void {
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const n = fbm60(x, y, TS, seed);
      px.set(x, y, pickDither([T.forestFloor, T.forestDeep, T.forestMid], n * 0.85, x, y), 255, 0.15 + n * 0.12);
    }
  }
  const crowns: { cx: number; cy: number; r: number; s: number }[] = [];
  for (let k = 0; k < 15; k++) {
    crowns.push({
      cx: hash2d(k, 11, seed) * TS,
      cy: hash2d(k, 12, seed) * TS,
      r: 7.2 + hash2d(k, 13, seed) * 5.0,
      s: k,
    });
  }
  crowns.sort((a, b) => a.cy - b.cy);
  const wrapD = (d: number): number => d - TS * Math.round(d / TS);

  // Cast tree shadows (down-right)
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      for (const c of crowns) {
        const dx = wrapD(x + 0.5 - c.cx - 3.0);
        const dy = wrapD(y + 0.5 - c.cy - 4.0);
        if (dx * dx + dy * dy <= c.r * c.r) {
          px.set(x, y, T.forestFloor, 255, 0.1);
          break;
        }
      }
    }
  }

  // Layered normal-shaded leafy pine/oak crowns
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      for (const c of crowns) {
        const dx = wrapD(x + 0.5 - c.cx);
        const dy = wrapD(y + 0.5 - c.cy);
        const leaf = (vnoise(x, y, 5, TS, seed + c.s) - 0.5) * 2.6;
        const r = c.r + leaf;
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r) continue;
        const nx = clamp(dx / c.r, -0.95, 0.95);
        const ny = clamp(dy / c.r, -0.95, 0.95);
        const nz = Math.sqrt(Math.max(0.05, 1 - Math.min(0.95, nx * nx + ny * ny)));
        const ndl = clamp((nx * LX + ny * LY + nz * LZ) / L_LEN, 0, 1);
        const clump = (hash2d(x, y, seed + 99 + c.s) - 0.5) * 0.2;
        const col = pickDither(FOREST_RAMP, 0.08 + 0.88 * ndl + clump, x, y);
        px.set(x, y, col, 255, 0.45 + nz * 0.5, nx, ny, nz);
      }
    }
  }
}

function paintRidge2x(px: Px2x, seed: number): void {
  paintTurf2x(px, seed);
  const heightAt = (x: number, y: number): number =>
    0.64 * vnoise(x, y, 30, TS, seed + 5) + 0.36 * vnoise(x, y, 12, TS, seed + 6);

  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const dx = heightAt(x + 2, y) - heightAt(x - 2, y);
      const dy = heightAt(x, y + 2) - heightAt(x, y - 2);
      const slope = -(dx * LX + dy * LY) * 9.5;
      const h = heightAt(x, y);
      if (h > 0.7 && hash2d(x >> 1, y >> 1, seed + 2) < (h - 0.7) * 5.2) {
        const col = pickDither(ROCK_RAMP, 0.5 + slope * 0.55, x, y);
        px.set(x, y, col, 255, 0.62 + (h - 0.7) * 1.1);
        continue;
      }
      if (Math.abs(slope) < 0.1) continue;
      const jitter = (hash2d(x, y, seed + 1) - 0.5) * 0.24;
      const col =
        slope > 0
          ? pickDither([T.grassMid, T.grassLight, T.grassHi], slope + jitter, x, y)
          : pickDither([T.grassDark, T.grassDeep, T.forestFloor], -slope + jitter, x, y);
      px.set(x, y, col, 255, 0.35 + h * 0.35);
    }
  }
}

function tarmacPixel2x(x: number, y: number, seed: number): number {
  const n = fbm60(x, y, TS, seed + 40) * 0.5 + (hash2d(x, y, seed + 41) - 0.5) * 0.3;
  if (hash2d(x, y, seed + 42) < 0.02) return T.tarmacCrack;
  return pickDither(TARMAC_RAMP, 0.25 + n, x, y);
}

function dirtPixel2x(x: number, y: number, seed: number): number {
  const n = fbm60(x, y, TS, seed + 50) + (hash2d(x, y, seed + 51) - 0.5) * 0.28;
  return pickDither(DIRT_RAMP, n, x, y);
}

function roadPixel2x(x: number, y: number, u: number, along: number, seed: number): readonly [number, number] | null {
  const au = Math.abs(u);
  const wobble = (vnoise(x, y, 10, TS, seed + 60) - 0.5) * 3.0;
  if (au < 12) {
    if (au > 10.2) return [T.tarmacDark, 0.32];
    if (au > 8.1 && au < 9.7 && hash2d(x >> 1, y >> 1, seed + 61) < 0.8) return [T.laneMark, 0.38];
    if (au < 1.7 && mod(along, 20) < 10 && hash2d(x >> 1, y >> 1, seed + 62) < 0.88) return [T.laneMark, 0.38];
    if (au > 4.4 && au < 6.6) {
      return [hash2d(x, y, seed + 63) < 0.45 ? T.tarmacDark : tarmacPixel2x(x, y, seed), 0.34];
    }
    return [tarmacPixel2x(x, y, seed), 0.36];
  }
  if (au < 16.8 + wobble) return [dirtPixel2x(x, y, seed), 0.28];
  return null;
}

function paintRoadV2x(px: Px2x, seed: number): void {
  paintTurf2x(px, seed);
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const hit = roadPixel2x(x, y, x + 0.5 - 30, y + 0.5, seed);
      if (hit) px.set(x, y, hit[0], 255, hit[1]);
    }
  }
}

function paintRoadBend2x(px: Px2x, seed: number): void {
  paintTurf2x(px, seed);
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const dx = TS - (x + 0.5);
      const dy = TS - (y + 0.5);
      const r = Math.hypot(dx, dy);
      const along = Math.atan2(dy, dx) * 30;
      const hit = roadPixel2x(x, y, r - 30, along, seed);
      if (hit) px.set(x, y, hit[0], 255, hit[1]);
    }
  }
}

function riverCenter2x(y: number): number {
  return 30 + 3.2 * Math.sin(((y + 0.5) * 2 * Math.PI) / TS);
}

function paintRiver2x(px: Px2x, seed: number, phase: number): void {
  paintTurf2x(px, seed);
  for (let y = 0; y < TS; y++) {
    const cx = riverCenter2x(y);
    for (let x = 0; x < TS; x++) {
      const u = x + 0.5 - cx;
      const au = Math.abs(u);
      const bank = (vnoise(x, y, 10, TS, seed + 70) - 0.5) * 2.8;
      const half = 12.8 + bank * 0.5;
      if (au <= half) {
        const depth = 1 - au / half;
        let c = pickDither(WATER_RAMP, depth * 1.05, x, y);
        const streak = mod(2 * y + x + phase * 2, 20);
        if (streak < 2 && hash2d(x >> 1, y >> 1, seed + 71 + phase) < 0.68) {
          c = depth > 0.5 ? T.waterMid : T.waterLight;
        }
        if (au > half - 2.2 && bayer4(x + phase, y) < 0.52) c = T.waterFoam;
        px.set(x, y, c, 255, 0.08 + (1 - depth) * 0.08);
      } else if (au <= half + 4.4 + bank) {
        const col = pickDither([T.mud, T.dirtDark, T.dirt], (au - half) / 5.0, x, y);
        px.set(x, y, col, 255, 0.22);
      }
    }
  }
}

function paintBridge2x(px: Px2x, seed: number): void {
  paintRiver2x(px, seed, 0);
  const top = 20;
  const bot = 39;
  const x0 = 8;
  const x1 = 52;

  // Cast shadow on water below deck
  for (let y = bot + 1; y <= bot + 5; y++) {
    for (let x = x0; x < x1; x++) {
      if (y <= bot + 2 || bayer4(x, y) < 0.52) px.set(x, y, T.deckShadow, 255, 0.08);
    }
  }

  // Beveled stone abutments on each bank (strictly TERRAIN_S1 rock ramp!)
  for (const ax of [x0 - 6, x1]) {
    px.bevelPlate(ax, top - 2, 6, bot - top + 6, ROCK_RAMP, 2, 0.72, 6);
  }

  // Deck surface & structural riveted steel girders (strictly TERRAIN_S1 bridge colors!)
  const deckRamp: MaterialRamp = [T.girderDark, T.girder, T.deck, T.deckLight];
  for (let x = x0; x < x1; x++) {
    px.set(x, top, T.girderDark, 255, 0.82);
    px.set(x, top + 1, T.girder, 255, 0.85);
    px.set(x, top + 2, T.deckLight, 255, 0.88);
    px.set(x, top + 3, T.girderDark, 255, 0.76);

    px.set(x, bot - 3, T.girderDark, 255, 0.76);
    px.set(x, bot - 2, T.deckLight, 255, 0.85);
    px.set(x, bot - 1, T.girder, 255, 0.82);
    px.set(x, bot, T.girderDark, 255, 0.74);

    for (let y = top + 4; y <= bot - 4; y++) {
      const seamX = mod(x - x0, 14) === 0;
      const seamHi = mod(x - x0, 14) === 1;
      let c = pickDither(
        deckRamp,
        0.85 - (y - top - 4) / (bot - top - 7) * 0.55 + (hash2d(x, y, seed + 80) - 0.5) * 0.2,
        x,
        y,
      );
      if (seamX || y === 30) c = T.girderDark;
      else if (seamHi || y === 31) c = T.deckLight;
      else if (hash2d(x >> 2, y >> 1, seed + 81) < 0.08) c = T.rust;
      px.set(x, y, c, 255, seamX ? 0.55 : 0.72);
    }

    if (mod(x - x0, 6) === 2) {
      px.rivet(x, top + 1, T.rivet, T.girderDark);
      px.rivet(x, bot - 2, T.rivet, T.girderDark);
    }
  }
  for (let x = x0 + 3; x < x1 - 4; x += 14) {
    px.rivet(x, top + 5, T.rivet, T.girderDark);
    px.rivet(x + 7, top + 5, T.rivet, T.girderDark);
    px.rivet(x, bot - 6, T.rivet, T.girderDark);
    px.rivet(x + 7, bot - 6, T.rivet, T.girderDark);
  }
}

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

/**
 * Sector 2 Azure Armada software-WebGL ocean shimmer glint (`64×32`, `L0_Terrain`, Palette-Law 5-path safe).
 * Uses audited `ocean_fleet` water tones (`S <= 0.45, V <= 0.48`) so pooled L0b glints animate crisp Toaplan
 * horizontal wave crests when GPU `WaterFilter` is detached (balanced SwiftShader / retro) with `0 B` extra VRAM.
 */
function paintS2WaveGlint2x(px: Px2x, frame: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const shallow = 0x385764;
  const light = 0x456f79;
  const foam = 0x6d7a7a;
  const phaseShift = frame === 0 ? 0 : 12;
  const ribbons: readonly (readonly [number, number, number, number])[] =
    frame === 0
      ? [
          [7, 30, 22, 2.2],
          [16, 34, 27, 2.6],
          [24, 24, 18, 2.0],
        ]
      : [
          [8, 26, 20, 2.0],
          [17, 36, 28, 2.6],
          [25, 30, 21, 2.2],
        ];

  for (let i = 0; i < ribbons.length; i++) {
    const [cy, cx, halfSpan, halfThick] = ribbons[i]!;
    for (let y = Math.max(0, Math.floor(cy - halfThick - 2)); y <= Math.min(h - 1, Math.ceil(cy + halfThick + 2)); y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / halfSpan;
        if (Math.abs(dx) > 1.0) continue;
        const rippleY = Math.sin((x + phaseShift) * 0.22 + i * 1.9) * 1.1;
        const dy = (y - (cy + rippleY)) / (halfThick * (1 - 0.55 * dx * dx));
        const d2 = dx * dx * 0.45 + dy * dy;
        if (d2 > 1.0) continue;
        const falloff = 1 - d2;
        if (falloff > 0.62) {
          px.set(x, y, foam, Math.round(145 + falloff * 60));
        } else if (falloff > 0.30) {
          px.set(x, y, light, Math.round(96 + falloff * 75));
        } else if (bayer4(x + phaseShift, y) < falloff * 2.4) {
          px.set(x, y, shallow, 84);
        }
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L1 — 2× Craters, Napalm Scorch & 5 Richly Detailed Charred Ground Husks
// ─────────────────────────────────────────────────────────────────────────────

function paintCrater2x(px: Px2x, seed: number): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const R = px.w * 0.5 - 3.2;
  const invLightXY = 1 / Math.sqrt(LX * LX + LY * LY);

  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const ang = Math.atan2(dy, dx);
      const radialRay = Math.sin(ang * 7 + seed) * 0.06;
      const n = vnoise(x, y, 6, 0, seed);
      const rr = d / (R * (0.86 + 0.24 * n + radialRay));
      const toLight = ((dx * LX + dy * LY) / d) * invLightXY;

      if (rr <= 0.38) {
        const col = pickDither([G.craterPit, G.craterDeep], rr / 0.38 + (hash2d(x, y, seed) - 0.5) * 0.3, x, y);
        px.set(x, y, col, 255, 0.08 + rr * 0.2);
      } else if (rr <= 0.74) {
        // Concave inner crater bowl: bottom-right catches top-left light!
        const col = pickDither([G.craterDeep, G.craterWall, G.craterWallLit], 0.5 - 0.5 * toLight, x, y);
        const ux = (-dx / d) * 0.72;
        const uy = (-dy / d) * 0.72;
        px.set(x, y, col, 255, 0.18 + (rr - 0.38) * 1.4, ux, uy, 0.68);
      } else if (rr <= 1.0) {
        // Raised blasted earth rim: top-left catches sun, bottom-right drops to shadow
        const col = pickDither([G.craterWall, G.craterRim, G.craterRimLit], 0.5 + 0.5 * toLight, x, y);
        const ux = (dx / d) * 0.68;
        const uy = (dy / d) * 0.68;
        px.set(x, y, col, 255, 0.75 - (rr - 0.74) * 1.5, ux, uy, 0.72);
      } else if (rr <= 1.32 && hash2d(x >> 1, y >> 1, seed + 3) < (1.32 - rr) * 1.45) {
        const col = hash2d(x, y, seed + 4) < 0.52 ? G.craterDebris : G.craterRim;
        px.set(x, y, col, 255, 0.32);
      }
    }
  }
}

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

const HUSK_RAMP: MaterialRamp = [G.craterPit, V.huskDark, V.huskMid, V.huskRim];

function paintScorchHalo(px: Px2x, cx: number, cy: number, rx: number, ry: number, seed: number): void {
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const d = Math.hypot(dx, dy);
      const n = (vnoise(x, y, 6, 0, seed) - 0.5) * 0.35;
      if (d + n < 0.96) {
        px.set(x, y, d < 0.55 ? G.craterPit : G.craterDeep, 210, 0.12);
      }
    }
  }
}

function paintEmberPit(px: Px2x, cx: number, cy: number, rx: number, ry: number, seed: number): void {
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const r = Math.hypot(dx, dy) + (vnoise(x, y, 4, 0, seed) - 0.5) * 0.32;
      if (r > 1.0) continue;
      if (r < 0.55) {
        const ember = hash2d(x >> 1, y >> 1, seed + 5) < 0.24;
        px.set(x, y, ember ? V.huskEmber : G.craterPit, 255, 0.1);
        if (ember) px.setEmissive(x, y, V.huskEmber, 175);
      } else {
        px.set(x, y, r < 0.8 ? V.huskDark : V.huskRim, 255, 0.24);
      }
    }
  }
}

function paintCharredTread(px: Px2x, x: number, y: number, w: number, h: number, brokenGapY: number): void {
  for (let yy = y; yy < y + h; yy++) {
    if (yy >= brokenGapY && yy < brokenGapY + 4) continue;
    const rib = mod(yy, 4) === 0;
    for (let xx = x; xx < x + w; xx++) {
      const edge = xx === x || xx === x + w - 1;
      px.set(xx, yy, edge ? G.craterPit : rib ? V.huskRim : V.huskDark, 255, rib ? 0.42 : 0.28);
    }
  }
}

function paintHuskTankLight2x(px: Px2x): void {
  paintScorchHalo(px, 18, 20, 17, 19, 301);
  // Snapped charred treads
  paintCharredTread(px, 2, 4, 6, 32, 23);
  paintCharredTread(px, 28, 5, 6, 30, 14);
  // Buckled beveled charred hull
  px.bevelPlate(7, 5, 22, 29, HUSK_RAMP, 3, 0.55, 8);
  px.panelSeam(9, 11, 27, 11, G.craterPit, V.huskRim);
  px.panelSeam(9, 28, 27, 28, G.craterPit, V.huskRim);
  // Ruined engine vents
  for (let x = 11; x <= 25; x += 3) px.rect(x, 7, 2, 4, G.craterPit, 255, 0.2);
  // Blown turret ring pit + glowing embers
  paintEmberPit(px, 18, 19, 7.5, 7.2, 302);
  // Bent snapped gun barrel angled askew across the glacis
  px.line(18, 21, 25, 36, V.huskRim, 255, 3);
  px.line(18, 21, 24, 35, V.huskDark, 255, 1);
  // Rivets & scattered armor fragments
  px.rivet(9, 6, V.huskRim, G.craterPit);
  px.rivet(25, 6, V.huskRim, G.craterPit);
  px.rivet(9, 31, V.huskRim, G.craterPit);
  px.rivet(25, 31, V.huskRim, G.craterPit);
  px.outline(G.craterPit, 1, false);
}

function paintHuskTankHeavy2x(px: Px2x): void {
  paintScorchHalo(px, 24, 28, 23, 27, 311);
  paintCharredTread(px, 3, 4, 8, 48, 31);
  paintCharredTread(px, 37, 4, 8, 48, 17);
  // Twisted side skirts
  px.bevelPlate(10, 6, 4, 42, HUSK_RAMP, 1, 0.5, 6);
  px.bevelPlate(34, 6, 4, 40, HUSK_RAMP, 1, 0.5, 6);
  // Heavy buckled hull
  px.bevelPlate(13, 5, 22, 45, HUSK_RAMP, 3, 0.6, 8);
  px.panelSeam(15, 15, 33, 15, G.craterPit, V.huskRim);
  px.panelSeam(15, 38, 33, 38, G.craterPit, V.huskRim);
  // Blown rear engine bay crack with dim coals
  paintEmberPit(px, 24, 10, 6, 3.8, 312);
  // Gaping destroyed main turret ring
  paintEmberPit(px, 24, 28, 9.5, 9.2, 313);
  // Half-collapsed cupola chunk clinging to the top-left rim
  px.dome(19, 23, 4.5, 4.0, HUSK_RAMP, 0.65, 8);
  // Broken main gun with shattered muzzle brake
  px.line(24, 32, 16, 51, V.huskRim, 255, 4);
  px.line(24, 32, 17, 50, V.huskDark, 255, 2);
  px.rect(13, 49, 6, 4, V.huskMid, 255, 0.45);
  for (const [rx, ry] of [
    [15, 7],
    [31, 7],
    [15, 46],
    [31, 46],
  ] as const) {
    px.rivet(rx, ry, V.huskRim, G.craterPit);
  }
  px.outline(G.craterPit, 1, false);
}

function paintHuskBunker2x(px: Px2x): void {
  paintScorchHalo(px, 22, 22, 21, 21, 321);
  // Fractured octagonal concrete & steel pillbox walls
  px.shadePoly(
    [
      [13, 4],
      [31, 4],
      [40, 13],
      [40, 31],
      [31, 40],
      [13, 40],
      [4, 31],
      [4, 13],
    ],
    [G.craterPit, V.huskDark, V.huskMid, V.huskRim, E.concreteDark],
    { baseHeight: 0.62, specPower: 6 },
  );
  // Jagged collapsed roof slabs around the rim
  px.bevelPlate(7, 7, 11, 10, HUSK_RAMP, 2, 0.7, 6);
  px.bevelPlate(27, 26, 10, 11, HUSK_RAMP, 2, 0.68, 6);
  // Caved-in blasted interior pit
  paintEmberPit(px, 22, 22, 10.5, 10.5, 322);
  // Protruding twisted rebar & snapped AA gun stub
  px.line(15, 14, 21, 19, V.huskRim, 255, 1);
  px.line(29, 15, 24, 20, V.huskRim, 255, 1);
  px.line(22, 25, 22, 37, V.huskMid, 255, 3);
  px.outline(G.craterPit, 1, false);
}

function paintHuskDepot2x(px: Px2x): void {
  paintScorchHalo(px, 18, 18, 17, 17, 331);
  // Cracked concrete foundation pad
  px.bevelPlate(4, 4, 28, 28, [G.craterPit, V.huskDark, V.huskMid, V.huskRim], 2, 0.42, 6);
  px.panelSeam(6, 18, 30, 18, G.craterPit);
  px.panelSeam(18, 6, 18, 30, G.craterPit);
  // Ruptured cylindrical tank shells curled open on left & right
  px.cylinder(6, 7, 9, 22, 'vertical', HUSK_RAMP, 0.58, 8);
  px.cylinder(21, 7, 9, 22, 'vertical', HUSK_RAMP, 0.58, 8);
  // Central fuel/munitions blast crater eating into both tanks
  paintEmberPit(px, 18, 18, 9.5, 8.5, 332);
  // Scorched pipe struts
  px.line(7, 11, 14, 14, V.huskRim, 255, 2);
  px.line(29, 25, 22, 21, V.huskRim, 255, 2);
  px.outline(G.craterPit, 1, false);
}

function paintHuskConvoy2x(px: Px2x): void {
  paintScorchHalo(px, 20, 34, 19, 32, 341);
  // Blown tires / charred wheel hubs on 3 axles
  for (const wy of [12, 36, 52]) {
    px.rect(5, wy, 4, 8, G.craterPit, 255, 0.25);
    px.rect(31, wy, 4, 8, G.craterPit, 255, 0.25);
    px.rect(6, wy + 2, 2, 4, V.huskRim, 255, 0.35);
    px.rect(32, wy + 2, 2, 4, V.huskRim, 255, 0.35);
  }
  // Burnt flatbed chassis & ribs (rear = top, cab = bottom, matching facing-down vehicles)
  px.bevelPlate(8, 6, 24, 38, HUSK_RAMP, 2, 0.52, 6);
  for (let y = 11; y <= 39; y += 7) px.panelSeam(10, y, 30, y, G.craterPit, V.huskRim);
  // Blasted cargo bed ember pit
  paintEmberPit(px, 20, 22, 9.0, 11.5, 342);
  // Toppled charred supply crate leaning off the deck
  px.bevelPlate(10, 8, 9, 8, HUSK_RAMP, 1, 0.62, 6);
  // Buckled front cab with shattered dark windshield frame
  px.bevelPlate(9, 45, 22, 17, HUSK_RAMP, 3, 0.6, 8);
  px.rect(12, 52, 16, 5, G.craterPit, 255, 0.22);
  px.line(16, 52, 18, 57, V.huskRim, 255, 1);
  px.rivet(11, 47, V.huskRim, G.craterPit);
  px.rivet(28, 47, V.huskRim, G.craterPit);
  px.outline(G.craterPit, 1, false);
}

// ─────────────────────────────────────────────────────────────────────────────
// L2 — 2× Armored Freight Train (`train_loco`, `train_flatcar_{0,1}`)
// ─────────────────────────────────────────────────────────────────────────────

const STEEL_RAMP: MaterialRamp = [E.steelDeep, E.steelDark, E.steel, E.steelLight, E.steelHi];
const SLATE_RAMP: MaterialRamp = [E.slateDeep, E.slateDark, E.slate, E.slateLight, E.slateHi];
const OLIVE_RAMP: MaterialRamp = [E.oliveDeep, E.oliveDark, E.olive, E.oliveLight, E.oliveHi];
const BRASS_RAMP: MaterialRamp = [E.brassDeep, E.brassDark, E.brass, E.brassLight, E.brassHi];

function paintTrainLoco2x(px: Px2x): void {
  // Rear coupler knuckle (top)
  px.bevelPlate(13, 1, 6, 4, STEEL_RAMP, 1, 0.4, 10);
  // Heavy steel undercarriage & running-board side catwalks
  px.bevelPlate(3, 5, 26, 49, SLATE_RAMP, 2, 0.45, 10);
  // Rear armored engineer cab
  px.bevelPlate(4, 6, 24, 17, OLIVE_RAMP, 3, 0.78, 14);
  // Cab roof observation cupola + slit armored visors
  px.bevelPlate(8, 9, 16, 9, STEEL_RAMP, 2, 0.88, 16);
  px.rect(10, 19, 5, 2, E.glass, 255, 0.72);
  px.rect(17, 19, 5, 2, E.glass, 255, 0.72);
  px.set(11, 19, E.glassHi, 255, 0.76);
  px.set(18, 19, E.glassHi, 255, 0.76);

  // Cylindrical armored steam/diesel boiler nose
  px.cylinder(7, 23, 18, 28, 'vertical', STEEL_RAMP, 0.85, 20);
  // Brass boiler straps & recessed panel bands
  for (const by of [28, 36, 44]) {
    px.rect(7, by, 18, 2, E.brassDark, 255, 0.86);
    px.rect(8, by, 10, 1, E.brassLight, 255, 0.88);
  }
  // Side armored louver intakes on catwalks
  for (let y = 26; y <= 46; y += 4) {
    px.rect(4, y, 3, 2, E.steelDeep, 255, 0.48);
    px.rect(25, y, 3, 2, E.steelDeep, 255, 0.48);
  }
  // Steam dome + heavy riveted smokestack with dark flue
  px.dome(16, 32, 4.5, 4.5, BRASS_RAMP, 0.92, 22);
  px.dome(16, 42, 4.2, 4.2, STEEL_RAMP, 0.95, 20);
  px.rect(14, 40, 4, 4, E.muzzle, 255, 0.55);

  // Armored headlight housing & warm headlamp beam lens (facing down)
  px.bevelPlate(12, 49, 8, 5, STEEL_RAMP, 1, 0.84, 16);
  px.rect(14, 51, 4, 2, FX.flashCream, 255, 0.9);
  for (let x = 14; x < 18; x++) {
    px.setEmissive(x, 51, FX.flashCream, 240);
    px.setEmissive(x, 52, FX.fireYellow, 200);
  }

  // V-shaped slatted armored iron cowcatcher at front nose
  px.shadePoly(
    [
      [4, 53],
      [28, 53],
      [24, 59],
      [16, 62],
      [8, 59],
    ],
    STEEL_RAMP,
    { baseHeight: 0.65, specPower: 14 },
  );
  // Cowcatcher diagonal grille bars & hazard stripe
  for (let x = 7; x <= 25; x += 3) {
    px.line(x, 54, 16 + Math.round((x - 16) * 0.45), 60, E.steelDeep, 255, 1);
  }
  for (let x = 6; x <= 24; x += 4) px.rect(x, 53, 2, 2, E.hazard, 255, 0.72);

  // Perimeter rivets
  for (const ry of [7, 14, 21, 51]) {
    px.rivet(5, ry, E.rivet, E.steelDeep);
    px.rivet(25, ry, E.rivet, E.steelDeep);
  }
  px.outline(E.outline, 1, false);
}

function paintTrainFlatcarBase2x(px: Px2x): void {
  // Top & bottom couplers
  px.bevelPlate(12, 1, 6, 4, STEEL_RAMP, 1, 0.42, 10);
  px.bevelPlate(12, 51, 6, 4, STEEL_RAMP, 1, 0.42, 10);
  // Armored flatcar deck with steel rim
  px.bevelPlate(2, 5, 26, 46, SLATE_RAMP, 2, 0.56, 12);
  // Deck planks & riveted tie-down rail
  for (let y = 11; y <= 45; y += 6) px.panelSeam(4, y, 25, y, E.slateDeep, E.slateLight);
  for (let y = 7; y <= 47; y += 8) {
    px.rivet(3, y, E.rivet, E.steelDeep);
    px.rivet(25, y, E.rivet, E.steelDeep);
  }
}

function paintTrainFlatcar0(px: Px2x): void {
  paintTrainFlatcarBase2x(px);
  // Twin armored munitions crates with steel strapping & hazard stencil
  for (const cy of [8, 30]) {
    px.bevelPlate(6, cy, 18, 17, OLIVE_RAMP, 3, 0.82, 12);
    px.panelSeam(8, cy + 8, 22, cy + 8, E.oliveDeep, E.oliveHi);
    // Steel hold-down straps
    px.rect(9, cy, 2, 17, E.steelDark, 255, 0.85);
    px.rect(19, cy, 2, 17, E.steelDark, 255, 0.85);
    px.rect(13, cy + 3, 4, 2, E.hazard, 255, 0.84);
    px.rivet(7, cy + 2, E.rivet, E.oliveDeep);
    px.rivet(21, cy + 2, E.rivet, E.oliveDeep);
    px.rivet(7, cy + 14, E.rivet, E.oliveDeep);
    px.rivet(21, cy + 14, E.rivet, E.oliveDeep);
  }
  px.outline(E.outline, 1, false);
}

function paintTrainFlatcar1(px: Px2x): void {
  paintTrainFlatcarBase2x(px);
  // Twin armored cylindrical fuel drums in front bay (top)
  px.cylinder(6, 8, 8, 19, 'vertical', BRASS_RAMP, 0.82, 18);
  px.cylinder(16, 8, 8, 19, 'vertical', BRASS_RAMP, 0.82, 18);
  px.rect(6, 13, 18, 2, E.steelDark, 255, 0.86);
  px.rect(6, 21, 18, 2, E.steelDark, 255, 0.86);
  // Armored deck AA gun cupola & twin barrels in rear bay (bottom)
  px.bevelPlate(7, 30, 16, 16, STEEL_RAMP, 2, 0.72, 14);
  px.dome(15, 38, 6.2, 6.2, OLIVE_RAMP, 0.88, 18);
  px.cylinder(12, 39, 2, 10, 'vertical', STEEL_RAMP, 0.84, 16);
  px.cylinder(16, 39, 2, 10, 'vertical', STEEL_RAMP, 0.84, 16);
  px.rivet(8, 31, E.rivet, E.steelDeep);
  px.rivet(20, 31, E.rivet, E.steelDeep);
  px.outline(E.outline, 1, false);
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — Multi-Stage Metal Slug Pyro Fireballs, Water Geysers, Debris, Steam & Pickups
// ─────────────────────────────────────────────────────────────────────────────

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

/**
 * Punchy multi-lobed retro-arcade (*Metal Slug / DoDonPachi*) fireball frame:
 * composed of expanding billowing smoke-fire puffs shaded from the explosion core outward
 * so outer billowing curls roll into dark charcoal while inner lobes burn white-gold!
 */
function paintExplosion2x(px: Px2x, frame: number, frames: number, seed: number): void {
  const size = px.w;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const p = frame / (frames - 1);
  const grow = 1 - (1 - p) * (1 - p);
  const maxR = size * 0.47;

  // Deterministic multi-lobed puff constellation expanding outward
  const lobeCount = size >= 48 ? 10 : 7;
  const lobes: { lx: number; ly: number; r: number; heatBias: number }[] = [];

  if (p < 0.65) {
    // Central incandescent core puff in early-to-mid frames
    lobes.push({
      lx: cx,
      ly: cy,
      r: maxR * (0.48 + 0.34 * grow) * (1 - p * 0.35),
      heatBias: 0.38 - p * 0.45,
    });
  }

  for (let k = 0; k < lobeCount; k++) {
    const a = (k / lobeCount) * Math.PI * 2 + hash2d(k, 1, seed) * 0.55;
    const dist = maxR * (0.24 + 0.52 * grow) * (0.76 + hash2d(k, 2, seed) * 0.34);
    const rad = maxR * (0.26 + 0.22 * Math.sin(p * Math.PI * 0.85 + 0.3)) * (0.78 + hash2d(k, 3, seed) * 0.36);
    lobes.push({
      lx: cx + Math.cos(a) * dist,
      ly: cy + Math.sin(a) * dist,
      r: rad,
      heatBias: (hash2d(k, 4, seed) - 0.5) * 0.16,
    });
  }

  // Hollowing core void radius in late frames so billowing curls break apart dramatically
  const voidR = p > 0.52 ? maxR * ((p - 0.52) / 0.48) * 0.52 : 0;
  const turbCell = size >= 48 ? 7 : 5;
  const turbSeed = seed + frame * 19;
  const invMaxR = 1 / Math.max(1, maxR);
  const frameHeatOffset = (frame === 0 ? 0.36 : 0) - p * 0.88;
  const lobeLen = lobes.length;

  for (let y = 0; y < size; y++) {
    const yc = y + 0.5;
    const dyC = yc - cy;
    const dyC2 = dyC * dyC;
    for (let x = 0; x < size; x++) {
      const xc = x + 0.5;
      const dxC = xc - cx;
      const dCenter = Math.sqrt(dxC * dxC + dyC2);
      const turb = (vnoise(x, y, turbCell, 0, turbSeed) - 0.5) * 0.28;

      if (voidR > 0 && dCenter < voidR * (1 + turb * 1.4)) continue;

      // Evaluate strongest enclosing billowing puff
      let bestCover = -1;
      let bestHeat = 0;
      const turbScale = 1 + turb;
      const distTerm = (1 - dCenter * invMaxR) * 0.48 + frameHeatOffset;
      for (let li = 0; li < lobeLen; li++) {
        const lb = lobes[li]!;
        const ldx = xc - lb.lx;
        const ldy = yc - lb.ly;
        const effR = lb.r * turbScale;
        const rad = effR > 1 ? effR : 1;
        const lDist2 = ldx * ldx + ldy * ldy;
        if (lDist2 > rad * rad) continue;
        const lDist = Math.sqrt(lDist2);
        const cover = 1 - lDist / rad;
        if (cover <= bestCover) continue;
        // Directional shading inside each puff: side facing explosion core burns hot,
        // outer billowing cheek rolls into deep red & dark charcoal smoke!
        const towardCenter =
          dCenter > 0.5 ? -(ldx * dxC + ldy * dyC) / ((lDist > 1 ? lDist : 1) * dCenter) : 1;
        bestCover = cover;
        bestHeat =
          cover * 0.65 +
          (0.5 + 0.5 * towardCenter) * 0.38 +
          distTerm +
          lb.heatBias;
      }

      if (bestCover < 0) continue;

      // Late-frame billowing smoke breakup
      if (p > 0.72 && bestCover < 0.28 && hash2d(x >> 1, y >> 1, seed + frame * 11) < (p - 0.72) * 2.2) {
        continue;
      }

      // Crisp dark charcoal curling smoke edge on outer rims from frame 1 onward
      let col: number;
      if (frame >= 1 && bestCover < 0.14 && bestHeat < 0.58) {
        col = FX.smokeDark;
      } else {
        col = pickDither(PYRO_RAMP, bestHeat, x, y, 0.26);
      }

      px.set(x, y, col, 255);
      if (col === FX.flashWhite || col === FX.flashCream || col === FX.fireYellow) {
        px.setEmissive(x, y, col, col === FX.flashWhite ? 255 : 200);
      }
    }
  }

  // Frame 0 blinding arcade starburst flare rays
  if (frame === 0) {
    const arm = Math.round(size * 0.34);
    px.line(cx - arm, cy, cx + arm, cy, FX.flashCream, 255, 2);
    px.line(cx, cy - arm, cx, cy + arm, FX.flashCream, 255, 2);
    const shortArm = Math.round(arm * 0.62);
    px.line(cx - shortArm, cy, cx + shortArm, cy, FX.flashWhite, 255, 2);
    px.line(cx, cy - shortArm, cx, cy + shortArm, FX.flashWhite, 255, 2);
  }

  // Flying ballistic hot sparks on mid frames
  if (frame >= 1 && frame <= frames - 2) {
    const sparkCount = size >= 48 ? 14 : 7;
    for (let k = 0; k < sparkCount; k++) {
      const a = hash2d(k, frame, seed + 3) * Math.PI * 2;
      const r = maxR * (0.65 + 0.32 * grow) * (0.85 + hash2d(k, frame, seed + 4) * 0.25);
      const sx = Math.round(cx + Math.cos(a) * r);
      const sy = Math.round(cy + Math.sin(a) * r);
      const sc = (k & 1) === 0 ? FX.spark : FX.fireOrange;
      px.rect(sx, sy, 2, 2, sc, 255);
      px.setEmissive(sx, sy, sc, 220);
    }
  }
}

function paintBombRing2x(px: Px2x): void {
  const c = px.w * 0.5;
  const minD2 = 38.9 * 38.9;
  const maxD2 = 61.7 * 61.7;
  for (let y = 0; y < px.h; y++) {
    const dy = y + 0.5 - c;
    const dy2 = dy * dy;
    if (dy2 > maxD2) continue;
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - c;
      const d2 = dx * dx + dy2;
      if (d2 < minD2 || d2 > maxD2) continue;
      const d = Math.sqrt(d2);
      const u = d - 57.0;
      if (u >= 4.6 || u <= -18) continue;
      if (Math.abs(u) < 1.8) {
        px.set(x, y, FX.ring, 255);
        px.setEmissive(x, y, FX.ring, 255);
      } else if (Math.abs(u) < 4.6) {
        const col = u > 0 ? FX.ringWarm : FX.flashCream;
        px.set(x, y, col, 232);
        px.setEmissive(x, y, col, 180);
      } else if (u < 0 && bayer4(x, y) < (1 + u / 18) * 0.44) {
        px.set(x, y, FX.flashCream, 115);
      }
    }
  }
}

/**
 * 2× Salvage EMP expanding electromagnetic shockwave ring (`128×128`, `L5_ExplosionsPickups`).
 * Electric cyan/ice-white ring with crisp radial arc crackles (0 forbidden-band hits raw + 4 CVD/HC).
 */
function paintEmpRing2x(px: Px2x): void {
  const c = px.w * 0.5;
  // |jag| <= 2.3, so u in (-16, 5) requires d in (37.7, 63.3)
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
  // 8 crisp electrostatic arc nodes spaced evenly around the EMP crest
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

/**
 * 2× Napalm Barrage / Napalm Carpet ignition flash plume (`48×48`, `L5_ExplosionsPickups`).
 * Rendered strictly as a brief `<= 18t` ignition flash above solid ground scorch decals.
 */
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
  // Rising incendiary sparks above the flash crown
  for (let k = 0; k < 8; k++) {
    const sx = Math.round(cx + (hash2d(k, 1, 742) - 0.5) * 32);
    const sy = Math.round(6 + hash2d(k, 2, 742) * 14);
    const sc = (k & 1) === 0 ? FX.spark : FX.fireOrange;
    px.rect(sx, sy, 2, 2, sc, 240);
    px.setEmissive(sx, sy, sc, 210);
  }
}

/**
 * 2× Muted cyan-grey water geyser splash (`36×56`, 4 frames).
 * NEVER uses `#ffffff` so water splashes cannot read as enemy bullet cores!
 */
const GEYSER_RAMP: MaterialRamp = [T.waterDeep, V.geyserBase, V.geyserMid, V.geyserFoam];

function paintWaterGeyser2x(px: Px2x, frame: 0 | 1 | 2 | 3): void {
  const w = px.w;
  const h = px.h;
  const cx = w * 0.5;
  const peakNorm = frame === 0 ? 0.36 : frame === 1 ? 0.72 : frame === 2 ? 0.94 : 0.78;
  const baseSpread = frame === 0 ? 11 : frame === 1 ? 13 : frame === 2 ? 15 : 17;

  // Base concentric foam splash collar at bottom
  for (let y = h - 12; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) / baseSpread;
      const dy = (y + 0.5 - (h - 6)) / 5.5;
      const r = Math.hypot(dx, dy);
      if (r <= 1.0 && r >= (frame === 3 ? 0.45 : 0.15)) {
        const col = pickDither(GEYSER_RAMP, 1 - Math.abs(r - 0.65) * 1.4, x, y, 0.25);
        px.set(x, y, col, frame === 3 ? 195 : 240);
      }
    }
  }

  // Rising multi-plume foaming water column
  const topY = Math.round(h - 6 - (h - 10) * peakNorm);
  for (let y = topY; y < h - 5; y++) {
    const t = (y - topY) / Math.max(1, h - 5 - topY); // 0 = crest top, 1 = splash base
    const colHalfW =
      frame === 3
        ? (5.5 + 8.5 * t) * (1 + 0.25 * Math.sin(t * 10))
        : (3.2 + 5.6 * Math.sin(t * Math.PI * 0.78) + 3.2 * t);
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      const ripple = (vnoise(x, y, 5, 0, 510 + frame * 17) - 0.5) * 4.5;
      const hw = colHalfW + ripple;
      if (Math.abs(dx) > hw) continue;

      // Cascading breakup on frame 3
      if (frame === 3 && t < 0.7 && hash2d(x >> 1, y >> 1, 519) < 0.42) continue;

      const u = Math.abs(dx) / Math.max(1, hw);
      // Crest & sunlit left flank catch muted cyan-grey foam (`V.geyserFoam`, never white!)
      const foam = (1 - t * 0.55) * (1 - u * 0.65) + (dx < 0 ? 0.14 : -0.08);
      const col = pickDither(GEYSER_RAMP, foam, x, y, 0.26);
      const alpha = u > 0.82 ? 190 : 245;
      px.set(x, y, col, alpha);
    }
  }

  // Flying muted spray droplets flanking the geyser crest
  const drops = frame === 0 ? 4 : frame === 1 ? 8 : 12;
  for (let k = 0; k < drops; k++) {
    const side = (k & 1) === 0 ? -1 : 1;
    const dx = side * (6 + hash2d(k, 1, 530 + frame) * 10);
    const dy = topY + hash2d(k, 2, 530 + frame) * (h - 12 - topY);
    const sx = Math.round(cx + dx);
    const sy = Math.round(dy);
    px.rect(sx, sy, 2, 2, (k & 2) === 0 ? V.geyserFoam : V.geyserMid, 220);
  }
}

/** 2× Dark beveled steel armor debris shards (`16×12`, 3 tumbling variants). */
const DEBRIS_RAMP: MaterialRamp = [V.huskDark, E.steelDeep, E.steelDark, E.steel, E.steelLight];

function paintDebrisPlate2x(px: Px2x, variant: 0 | 1 | 2): void {
  const polys: readonly (readonly Pt2[])[] = [
    [
      [2, 2],
      [13, 1],
      [14, 7],
      [9, 10],
      [1, 8],
    ],
    [
      [1, 4],
      [10, 1],
      [14, 5],
      [12, 10],
      [3, 9],
    ],
    [
      [3, 1],
      [14, 3],
      [11, 10],
      [5, 8],
      [1, 10],
    ],
  ];
  px.shadePoly(polys[variant]!, DEBRIS_RAMP, { baseHeight: 0.65, specPower: 14 });
  if (variant === 0) {
    px.rivet(4, 4, E.steelHi, E.steelDeep);
    px.rivet(10, 4, E.steelHi, E.steelDeep);
  } else if (variant === 1) {
    px.panelSeam(4, 5, 11, 7, V.huskDark, E.steelLight);
    px.rivet(8, 3, E.steelHi, E.steelDeep);
  } else {
    px.rivet(6, 4, E.steelHi, E.steelDeep);
    px.line(9, 4, 10, 8, V.huskEmber, 255, 1);
  }
  px.outline(E.outline, 1, false);
}

/** 2× Pressurized directional billowing steam jets (`20×16`, 3 frames, muted `V03_LIVING.steam*`). */
const STEAM_RAMP: MaterialRamp = [V.steamShadow, V.steamMid, V.steamLight];

function paintSteamJet2x(px: Px2x, frame: 0 | 1 | 2): void {
  const puffs: readonly (readonly (readonly [number, number, number, number])[])[] = [
    // Frame 0: tight pressurized nozzle jet
    [
      [4, 8, 3.2, 2.8],
      [8, 8, 4.2, 3.6],
      [13, 7.5, 4.4, 4.0],
    ],
    // Frame 1: expanding billowing curl
    [
      [4, 8, 3.0, 2.8],
      [9, 7, 5.2, 4.6],
      [14, 9, 4.8, 4.8],
      [12, 5, 3.6, 3.2],
    ],
    // Frame 2: dispersing wispy cloudlets
    [
      [7, 6, 4.0, 3.5],
      [13, 5, 4.4, 3.8],
      [15, 10, 4.2, 3.8],
      [9, 11, 3.6, 3.2],
    ],
  ];

  const list = puffs[frame]!;
  const maxAlpha = frame === 0 ? 220 : frame === 1 ? 188 : 145;

  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      let best = -1;
      let lit = 0;
      const n = (vnoise(x, y, 4, 0, 620 + frame * 13) - 0.5) * 0.25;
      for (const [cx, cy, rx, ry] of list) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const d = Math.hypot(dx, dy) + n;
        if (d > 1) continue;
        const cover = 1 - d;
        if (cover > best) {
          best = cover;
          lit = clamp(0.5 - dx * 0.35 - dy * 0.4 + cover * 0.3, 0, 1);
        }
      }
      if (best < 0) continue;
      if (best < 0.25 && bayer4(x, y) > best * 4) continue;
      const col = pickDither(STEAM_RAMP, lit, x, y, 0.24);
      const a = Math.round(maxAlpha * clamp(0.45 + best * 0.75, 0, 1));
      px.set(x, y, col, a);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L5 — 2× Pickups & Rescue Beacons (crisp beveled rims, highlights & outlines)
// ─────────────────────────────────────────────────────────────────────────────

function paintOctagonBadge2x(
  px: Px2x,
  innerRamp: MaterialRamp,
  rimRamp: MaterialRamp,
): void {
  const s = px.w;
  const c = 4;
  // Outer gold beveled octagon rim
  px.shadePoly(
    [
      [c, 1],
      [s - c, 1],
      [s - 1, c],
      [s - 1, s - c],
      [s - c, s - 1],
      [c, s - 1],
      [1, s - c],
      [1, c],
    ],
    rimRamp,
    { baseHeight: 0.8, specPower: 18 },
  );
  // Inner recessed colored emblem plate
  px.shadePoly(
    [
      [c + 1, 4],
      [s - c - 1, 4],
      [s - 4, c + 1],
      [s - 4, s - c - 1],
      [s - c - 1, s - 4],
      [c + 1, s - 4],
      [4, s - c - 1],
      [4, c + 1],
    ],
    innerRamp,
    { baseHeight: 0.6, specPower: 12 },
  );
}

const GOLD_RIM_RAMP: MaterialRamp = [PICKUP.rimGoldDark, PICKUP.rimGold, POWER.goldHi];

function paintPickupP2x(px: Px2x): void {
  paintOctagonBadge2x(px, [PICKUP.badgeDeep, PICKUP.badge, PICKUP.badgeLight], GOLD_RIM_RAMP);
  // Bold 2× chunky drop-shadowed `P` glyph
  const glyph = [
    '########..',
    '##########',
    '###....###',
    '###....###',
    '###....###',
    '##########',
    '########..',
    '###.......',
    '###.......',
    '###.......',
    '###.......',
    '###.......',
  ];
  // Drop shadow
  for (let gy = 0; gy < glyph.length; gy++) {
    const row = glyph[gy]!;
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === '#') px.set(8 + gx, 7 + gy, PICKUP.badgeDeep, 255);
    }
  }
  // Crisp white letter
  for (let gy = 0; gy < glyph.length; gy++) {
    const row = glyph[gy]!;
    for (let gx = 0; gx < row.length; gx++) {
      if (row[gx] === '#') {
        px.set(7 + gx, 6 + gy, PICKUP.letter, 255);
        px.setEmissive(7 + gx, 6 + gy, PICKUP.letter, 175);
      }
    }
  }
  px.outline(PICKUP.outline, 1, false);
}

function paintPickupPGlint2x(px: Px2x): void {
  paintPickupP2x(px);
  // Gleaming diagonal gold-white sheen sweep
  for (let y = 1; y < px.h - 1; y++) {
    for (let x = 1; x < px.w - 1; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      const diag = x + y;
      if (diag === 9 || diag === 10) {
        px.set(x, y, POWER.goldHi, 255);
        px.setEmissive(x, y, POWER.goldHi, 240);
      } else if (diag === 11 || diag === 12) {
        px.set(x, y, POWER.gold, 255);
        px.setEmissive(x, y, POWER.gold, 190);
      }
    }
  }
  // 4-point star sparkle on upper-right rim
  px.line(18, 2, 18, 8, POWER.goldHi, 255, 1);
  px.line(15, 5, 21, 5, POWER.goldHi, 255, 1);
  px.rect(17, 4, 3, 3, PICKUP.letter, 255);
  px.setEmissive(18, 5, PICKUP.letter, 255);
}

function paintPickupMedal2x(px: Px2x): void {
  // Gleaming domed gold coin
  px.dome(12, 12, 10.6, 10.6, [PICKUP.medalDeep, PICKUP.medalDark, PICKUP.medal, PICKUP.medalLight, PICKUP.medalHi], 0.85, 22);
  // Recessed engraved inner coin ring
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      const d = Math.hypot(x + 0.5 - 12, y + 0.5 - 12);
      if (d >= 7.8 && d <= 9.0) px.set(x, y, PICKUP.medalDark, 255);
    }
  }
  // Crisp crimson lightning bolt emblem
  const bolt: readonly Pt2[] = [
    [14.6, 3.6],
    [6.8, 13.0],
    [11.4, 13.0],
    [9.2, 20.6],
    [17.4, 10.6],
    [12.8, 10.6],
    [15.4, 3.6],
  ];
  px.fillPoly(bolt, PICKUP.bolt, 255);
  // Specular glint dots
  px.rect(11, 6, 2, 2, PICKUP.medalHi, 255);
  px.setEmissive(11, 6, PICKUP.medalHi, 220);
  px.outline(PICKUP.outline, 1, false);
}

function paintPickupBomb2x(px: Px2x): void {
  paintOctagonBadge2x(px, [PICKUP.bombBadge, PICKUP.bombBadgeLight], GOLD_RIM_RAMP);
  // Glossy spherical black-steel bomb
  px.dome(11, 14, 5.8, 5.8, [PICKUP.bombBody, PICKUP.bombBody, PICKUP.salvageDark, PICKUP.bombHi], 0.85, 24);
  // Brass fuse collar
  px.bevelPlate(13, 6, 4, 4, GOLD_RIM_RAMP, 1, 0.78, 14);
  // Burning fuse cord & blazing star spark
  px.line(16, 6, 19, 3, PICKUP.fuse, 255, 2);
  px.rect(18, 2, 3, 3, FX.spark, 255);
  px.set(19, 3, FX.flashWhite, 255);
  px.setEmissive(19, 3, FX.flashWhite, 255);
  px.outline(PICKUP.outline, 1, false);
}

function paintPickupSalvage2x(px: Px2x): void {
  const c = 10;
  // 6 machined beveled gear teeth
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const tx = Math.round(c - 2 + Math.cos(a) * 6.8);
    const ty = Math.round(c - 2 + Math.sin(a) * 6.8);
    px.bevelPlate(tx, ty, 4, 4, [PICKUP.salvageDark, PICKUP.salvage, PICKUP.salvageHi], 1, 0.72, 14);
  }
  // Machined gear hub
  px.dome(c, c, 6.2, 6.2, [PICKUP.salvageDark, PICKUP.salvage, PICKUP.salvageHi], 0.82, 18);
  // Dark center bore + gold lock-pin accent
  for (let y = 7; y <= 13; y++) {
    for (let x = 7; x <= 13; x++) {
      if (Math.hypot(x + 0.5 - c, y + 0.5 - c) <= 2.4) px.set(x, y, PICKUP.outline, 255);
    }
  }
  px.rect(6, 6, 2, 2, PICKUP.medalLight, 255);
  px.outline(PICKUP.outline, 1, false);
}

function paintPickupFragment2x(px: Px2x): void {
  // Jagged crystalline blueprint/tech shard
  px.shadePoly(
    [
      [4, 2],
      [18, 1.5],
      [22.5, 10],
      [16, 14.5],
      [19.5, 22.5],
      [6, 20.5],
      [1.5, 12],
    ],
    [PICKUP.blueprintDark, PICKUP.fragment, PICKUP.fragmentLight],
    { baseHeight: 0.78, specPower: 18 },
  );
  // Internal etched glowing schematic grid
  for (let y = 5; y <= 18; y++) {
    for (let x = 5; x <= 18; x++) {
      if (px.alphaAt(x, y) === 0) continue;
      if (mod(x, 5) === 0 || mod(y, 5) === 0) {
        px.set(x, y, PICKUP.blueprintLine, 255);
        px.setEmissive(x, y, PICKUP.blueprintLine, 180);
      }
    }
  }
  px.outline(PICKUP.outline, 1, false);
}

function paintPickupBlueprint2x(px: Px2x): void {
  // Unrolled technical blueprint sheet
  px.bevelPlate(3, 4, 18, 16, [PICKUP.blueprintDark, PICKUP.blueprint, PICKUP.fragmentLight], 2, 0.72, 12);
  // Technical schematic wireframe grid & aircraft plan lines
  for (let x = 6; x < 19; x += 4) px.rect(x, 7, 1, 10, PICKUP.blueprintDark, 255);
  px.rect(6, 9, 12, 2, PICKUP.blueprintLine, 255);
  px.rect(6, 13, 8, 2, PICKUP.blueprintLine, 255);
  px.rect(14, 11, 3, 4, PICKUP.blueprintLine, 255);
  // Shaded cylindrical rolled scroll end-caps
  px.cylinder(1, 2, 4, 20, 'vertical', [PICKUP.blueprintDark, PICKUP.blueprint, PICKUP.fragmentLight], 0.85, 16);
  px.cylinder(19, 2, 4, 20, 'vertical', [PICKUP.blueprintDark, PICKUP.blueprint, PICKUP.fragmentLight], 0.85, 16);
  // Center gold ribbon tie
  px.bevelPlate(10, 2, 4, 20, GOLD_RIM_RAMP, 1, 0.88, 18);
  px.outline(PICKUP.outline, 1, false);
}

function paintRescueBeacon2x(px: Px2x, pulse: 0 | 1): void {
  const c = 16;
  const rOut = pulse ? 14.6 : 12.2;
  const rIn = pulse ? 11.4 : 9.6;

  // Outer emerald pulsing transponder ring
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d >= rIn && d <= rOut) {
        const outerEdge = d > rOut - 1.4;
        const col = outerEdge || pulse ? PICKUP.beaconRing : PICKUP.beaconRingDark;
        px.set(x, y, col, 255);
        px.setEmissive(x, y, PICKUP.beaconRing, pulse ? 230 : 170);
      }
    }
  }
  // Domed emerald center hub
  px.dome(c, c, 7.0, 7.0, [PICKUP.beaconRingDark, PICKUP.beaconRing, POWER.emeraldHi], 0.82, 16);
  // Crisp white rescue cross
  px.rect(14, 9, 4, 14, PICKUP.beaconCore, 255);
  px.rect(9, 14, 14, 4, PICKUP.beaconCore, 255);
  for (let i = 9; i < 23; i++) {
    px.setEmissive(15, i, PICKUP.beaconCore, 255);
    px.setEmissive(16, i, PICKUP.beaconCore, 255);
    px.setEmissive(i, 15, PICKUP.beaconCore, 255);
    px.setEmissive(i, 16, PICKUP.beaconCore, 255);
  }
  if (pulse) {
    // Center emerald pulse pip
    px.rect(15, 15, 2, 2, PICKUP.beaconRing, 255);
  }
  px.outline(PICKUP.outline, 1, false);
}

// ─────────────────────────────────────────────────────────────────────────────
// L6 — Sovereign UNLIT 2× Enemy Bullets (4-frame strobe + crisp 1-logical-px dark rim, NO normalRgba, NO emissiveRgba)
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
    return dx + dy * dy; // tapered needle lens
  };

  // Pure-white core strobe (frame 0 = balanced reduced-flash static fallback)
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

  // Crisp 1-logical-pixel (2 native px, base) or 2-logical-pixel (4 native px, _hc) `#160520` solid dark rim
  for (let pass = 0; pass < outlinePx; pass++) {
    px.outline(ENEMY_BULLET.outline, 1, true);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// L7 / L8 — 2× Hitboxes & In-World HUD
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 12×12 player hitbox marker: EXACT `8×8 = 64` pure-white `#ffffff` center pixels,
 * framed by 1 px pilot-colored rim + 1 px dark contrast outer border!
 */
function paintHitbox2x(px: Px2x, innerRim: number, outerRim: number): void {
  // 8×8 pure-white center at x ∈ [2..9], y ∈ [2..9] => EXACTLY 64 pure-white pixels
  px.rect(2, 2, 8, 8, HUD.hitboxCore, 255);
  px.outline(innerRim, 1, true);
  px.outline(outerRim, 1, false);
}

function paintGrazeRing2x(px: Px2x): void {
  const c = px.w * 0.5;
  for (let y = 0; y < px.h; y++) {
    const dy = y + 0.5 - c;
    const dy2 = dy * dy;
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - c;
      const d = Math.sqrt(dx * dx + dy2);
      if (Math.abs(d - 31.2) > 1.15) continue;
      px.set(x, y, HUD.graze, bayer4(x, y) < 0.5 ? 215 : 140);
    }
  }
}

function paintShatterRing2x(px: Px2x): void {
  const c = px.w * 0.5;
  const minD2 = 56.9 * 56.9;
  const maxD2 = 73.1 * 73.1;
  for (let y = 0; y < px.h; y++) {
    const dy = y + 0.5 - c;
    const dy2 = dy * dy;
    if (dy2 > maxD2) continue;
    for (let x = 0; x < px.w; x++) {
      const dx = x + 0.5 - c;
      const d2 = dx * dx + dy2;
      if (d2 < minD2 || d2 > maxD2) continue;
      const d = Math.sqrt(d2);
      const u = d - 69.0;
      if (u >= 4.0 || u <= -12) continue;
      const ang = Math.atan2(dy, dx);
      const crack = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 14);
      const gap = hash2d(crack, 0, 808) < 0.35 && Math.abs(Math.sin(ang * 7)) < 0.18;
      if (gap) continue;
      if (Math.abs(u) < 1.6) {
        px.set(x, y, HUD.shatterCore, 255);
      } else if (Math.abs(u) < 4.0) {
        px.set(x, y, HUD.shatter, 225);
      } else if (u < 0 && bayer4(x, y) < (1 + u / 12) * 0.36) {
        px.set(x, y, HUD.shatter, 125);
      }
    }
  }
  // Flung ice-white shield crystal shards
  for (let k = 0; k < 14; k++) {
    const a = hash2d(k, 1, 809) * Math.PI * 2;
    const r = 60 + hash2d(k, 2, 809) * 10;
    px.rect(Math.round(c + Math.cos(a) * r), Math.round(c + Math.sin(a) * r), 2, 2, HUD.shatterCore, 255);
  }
}

function paintBossPip2x(px: Px2x, alive: boolean): void {
  if (alive) {
    px.dome(6, 6, 4.4, 4.4, [POWER.goldDeep, HUD.pipAlive, HUD.pipAliveHi], 0.85, 20);
    px.rect(4, 4, 2, 2, HUD.pipAliveHi, 255);
  } else {
    px.dome(6, 6, 4.4, 4.4, [HUD.pipDeadX, HUD.pipDead], 0.5, 6);
    px.line(3, 3, 8, 8, HUD.pipDeadX, 255, 2);
    px.line(8, 3, 3, 8, HUD.pipDeadX, 255, 2);
  }
  px.outline(HUD.pipOutline, 1, true);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public 2× Terrain, Husks, Train, Pyro/Water/Debris, Pickups & L6 Bullets Bakery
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
  if (globalOpts?.excludeIds && globalOpts.excludeIds.has(id)) return;
  const ax = opts?.anchorX ?? 0.5;
  const ay = opts?.anchorY ?? 0.5;
  const defaultNormals =
    opts?.includeNormals ??
    (layer === 'L0_Terrain' || layer === 'L1_GroundFX' || layer === 'L2_GroundUnits' || layer === 'L3_AirUnits');
  const normals = globalOpts?.includeNormals === false ? false : defaultNormals;
  const px = new Px2x(w, h, normals);
  paint(px);
  out.set(id, px.finalize(id, layer, ax, ay, 2, normals));
}

export function bakeTerrainAndFxSprites2x(globalOpts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  const includeFallbackTiles = globalOpts?.includeFallbackTiles !== false;

  // L0 — 2× Sector 1 legacy fallback terrain tiles (60×60, anchor [0, 0]) & clouds (128×96)
  if (includeFallbackTiles) {
    const tileOpts = { anchorX: 0, anchorY: 0, includeNormals: true } as const;
    bake(out, 'tile_s1_grass_0', TS, TS, 'L0_Terrain', (px) => paintTurf2x(px, 101), tileOpts, globalOpts);
    bake(out, 'tile_s1_grass_1', TS, TS, 'L0_Terrain', (px) => paintForest2x(px, 202), tileOpts, globalOpts);
    bake(out, 'tile_s1_grass_2', TS, TS, 'L0_Terrain', (px) => paintRidge2x(px, 303), tileOpts, globalOpts);
    bake(out, 'tile_s1_road_v', TS, TS, 'L0_Terrain', (px) => paintRoadV2x(px, 404), tileOpts, globalOpts);
    bake(out, 'tile_s1_road_bend', TS, TS, 'L0_Terrain', (px) => paintRoadBend2x(px, 404), tileOpts, globalOpts);
    bake(out, 'tile_s1_river_0', TS, TS, 'L0_Terrain', (px) => paintRiver2x(px, 505, 0), tileOpts, globalOpts);
    bake(out, 'tile_s1_river_1', TS, TS, 'L0_Terrain', (px) => paintRiver2x(px, 505, 5), tileOpts, globalOpts);
    bake(out, 'tile_s1_bridge', TS, TS, 'L0_Terrain', (px) => paintBridge2x(px, 505), tileOpts, globalOpts);
  }
  bake(out, 'cloud_shadow_0', 128, 96, 'L0_Terrain', paintCloudShadow2x, { includeNormals: false }, globalOpts);
  bake(out, 'cloud_wisp_0', 128, 96, 'L0_Terrain', paintCloudWisp2x, { includeNormals: false }, globalOpts);
  bake(out, 's2_wave_glint_0', 64, 32, 'L0_Terrain', (px) => paintS2WaveGlint2x(px, 0), { includeNormals: false }, globalOpts);
  bake(out, 's2_wave_glint_1', 64, 32, 'L0_Terrain', (px) => paintS2WaveGlint2x(px, 1), { includeNormals: false }, globalOpts);

  // L1 — 2× craters, napalm scorch & 5 charred ground husks
  bake(out, 'crater_sm', 32, 32, 'L1_GroundFX', (px) => paintCrater2x(px, 11), undefined, globalOpts);
  bake(out, 'crater_lg', 56, 56, 'L1_GroundFX', (px) => paintCrater2x(px, 12), undefined, globalOpts);
  bake(out, 'napalm_scorch_0', 48, 48, 'L1_GroundFX', (px) => paintNapalmScorch2x(px, 21), { includeNormals: false }, globalOpts);
  bake(out, 'napalm_scorch_1', 48, 48, 'L1_GroundFX', (px) => paintNapalmScorch2x(px, 22), { includeNormals: false }, globalOpts);
  bake(out, 'husk_tank_light', 36, 40, 'L1_GroundFX', paintHuskTankLight2x, undefined, globalOpts);
  bake(out, 'husk_tank_heavy', 48, 56, 'L1_GroundFX', paintHuskTankHeavy2x, undefined, globalOpts);
  bake(out, 'husk_bunker', 44, 44, 'L1_GroundFX', paintHuskBunker2x, undefined, globalOpts);
  bake(out, 'husk_depot', 36, 36, 'L1_GroundFX', paintHuskDepot2x, undefined, globalOpts);
  bake(out, 'husk_convoy', 40, 68, 'L1_GroundFX', paintHuskConvoy2x, undefined, globalOpts);

  // L2 — 2× Armored Freight Train
  bake(out, 'train_loco', 32, 64, 'L2_GroundUnits', paintTrainLoco2x, undefined, globalOpts);
  bake(out, 'train_flatcar_0', 30, 56, 'L2_GroundUnits', paintTrainFlatcar0, undefined, globalOpts);
  bake(out, 'train_flatcar_1', 30, 56, 'L2_GroundUnits', paintTrainFlatcar1, undefined, globalOpts);

  // L5 — Multi-stage pyro fireballs, bomb ring, water geysers, debris plates, steam jets, pickups & beacons
  for (let f = 0; f < 5; f++) {
    bake(out, `fx_explosion_sm_${f}`, 32, 32, 'L5_ExplosionsPickups', (px) => paintExplosion2x(px, f, 5, 31), undefined, globalOpts);
  }
  for (let f = 0; f < 6; f++) {
    bake(out, `fx_explosion_lg_${f}`, 64, 64, 'L5_ExplosionsPickups', (px) => paintExplosion2x(px, f, 6, 47), undefined, globalOpts);
  }
  bake(out, 'fx_bomb_ring', 128, 128, 'L5_ExplosionsPickups', paintBombRing2x, undefined, globalOpts);
  bake(out, 'fx_emp_ring', 128, 128, 'L5_ExplosionsPickups', paintEmpRing2x, undefined, globalOpts);
  bake(out, 'fx_napalm_barrage_plume', 48, 48, 'L5_ExplosionsPickups', paintNapalmBarragePlume2x, undefined, globalOpts);
  for (const f of [0, 1, 2, 3] as const) {
    bake(out, `fx_water_geyser_${f}`, 36, 56, 'L5_ExplosionsPickups', (px) => paintWaterGeyser2x(px, f), undefined, globalOpts);
  }
  for (const v of [0, 1, 2] as const) {
    bake(out, `fx_debris_plate_${v}`, 16, 12, 'L5_ExplosionsPickups', (px) => paintDebrisPlate2x(px, v), undefined, globalOpts);
    bake(out, `fx_steam_jet_${v}`, 20, 16, 'L5_ExplosionsPickups', (px) => paintSteamJet2x(px, v), undefined, globalOpts);
  }
  bake(out, 'pickup_p', 24, 24, 'L5_ExplosionsPickups', paintPickupP2x, undefined, globalOpts);
  bake(out, 'pickup_p_glint', 24, 24, 'L5_ExplosionsPickups', paintPickupPGlint2x, undefined, globalOpts);
  bake(out, 'pickup_medal', 24, 24, 'L5_ExplosionsPickups', paintPickupMedal2x, undefined, globalOpts);
  bake(out, 'pickup_bomb', 24, 24, 'L5_ExplosionsPickups', paintPickupBomb2x, undefined, globalOpts);
  bake(out, 'pickup_salvage', 20, 20, 'L5_ExplosionsPickups', paintPickupSalvage2x, undefined, globalOpts);
  bake(out, 'pickup_fragment', 24, 24, 'L5_ExplosionsPickups', paintPickupFragment2x, undefined, globalOpts);
  bake(out, 'pickup_blueprint', 24, 24, 'L5_ExplosionsPickups', paintPickupBlueprint2x, undefined, globalOpts);
  bake(out, 'rescue_beacon_0', 32, 32, 'L5_ExplosionsPickups', (px) => paintRescueBeacon2x(px, 0), undefined, globalOpts);
  bake(out, 'rescue_beacon_1', 32, 32, 'L5_ExplosionsPickups', (px) => paintRescueBeacon2x(px, 1), undefined, globalOpts);

  // L6 — Sovereign UNLIT 2× Enemy Bullets (4-frame core strobe + rotating rim petals + crisp 1-logical-px dark rim, NO normalRgba / emissiveRgba)
  const unlit = { includeNormals: false } as const;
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

  // L7 / L8 — 2× Hitboxes & In-World HUD
  bake(out, 'hitbox_p1', 12, 12, 'L7_PlayerHitboxes', (px) => paintHitbox2x(px, PLAYER.p1.main, HUD.hitboxP1Rim), unlit, globalOpts);
  bake(out, 'hitbox_p2', 12, 12, 'L7_PlayerHitboxes', (px) => paintHitbox2x(px, PLAYER.p2.main, HUD.hitboxP2Rim), unlit, globalOpts);
  bake(out, 'graze_ring', 68, 68, 'L7_PlayerHitboxes', paintGrazeRing2x, unlit, globalOpts);
  bake(out, 'shatter_ring', 148, 148, 'L8_InWorldHUD', paintShatterRing2x, unlit, globalOpts);
  bake(out, 'boss_pip_alive', 12, 12, 'L8_InWorldHUD', (px) => paintBossPip2x(px, true), unlit, globalOpts);
  bake(out, 'boss_pip_dead', 12, 12, 'L8_InWorldHUD', (px) => paintBossPip2x(px, false), unlit, globalOpts);

  return out;
}
