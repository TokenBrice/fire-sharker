/**
 * Fire Sharker — Code-Painted 2× Atmosphere, Ground FX, Sea Wakes, Special FX & Sovereign L6 Enemy Bullets.
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * Retains ONLY sprites still drawn at runtime with no committed sprite-pack replacement:
 *  - L0 Atmosphere & Clouds (12): `cloud_shadow_0`, `cloud_wisp_{0..5}` (W3C PixelLab cumulus), `fx_l2c_sea_spray`,
 *    `fx_l2c_ember`, `fx_l2c_dust_streak`, `fx_l2c_snow_mote`, `fx_l2c_mach_cirrus`
 *  - L1 Ground/Sea FX (5): `napalm_scorch_{0,1,2}` (W3C PixelLab scorches), `fx_sea_wake_{0,1}`
 *  - L2 Fallback (1): `sprite_missing_placeholder` (code-painted hazard-striped box for unresolved sprite ids)
 *  - L6 Sovereign Enemy Bullets (32): `bullet_enemy_{orb,med,diamond,needle}{,_1,_2,_3,_hc,_hc_1,_hc_2,_hc_3}`
 *    (code-painted by design per IMPLEMENTATION_PLAN_V0.8.md §5.2; UNLIT, pure-white strobing core + `#160520` rim).
 */
import {
  ENEMY,
  ENEMY_BULLET,
  TERRAIN_S1,
  V03_LIVING,
  WEAPON,
} from '../../palette';
import { decodePlDecal, PL_DECALS, type PlDecalId } from './plDecalsData';
import { Px2x, bayer4, hash2d, type BakedSprite2x, type MaterialRamp } from './px2x';

const T = TERRAIN_S1;
const V = V03_LIVING;
const FM = WEAPON.flamer;
const WAKE_FOAM_RAMP: MaterialRamp = [V.geyserBase, V.geyserMid, V.geyserFoam];

// ─────────────────────────────────────────────────────────────────────────────
// L0 — Clouds & Biome L2c Ambient Particles
// ─────────────────────────────────────────────────────────────────────────────

/** W3C PixelLab cumulus (64×48 native 1×, alpha <= 120) baked nearest ×2 into 128×96 2× sprites. */
export const CLOUD_WISP_IDS = ['cloud_wisp_0', 'cloud_wisp_1', 'cloud_wisp_2', 'cloud_wisp_3', 'cloud_wisp_4', 'cloud_wisp_5'] as const;
/** W3C PixelLab napalm scorches (24×24 native 1×, alpha <= 178, S <= 0.45, V <= 0.35) baked nearest ×2 into 48×48. */
export const NAPALM_SCORCH_IDS = ['napalm_scorch_0', 'napalm_scorch_1', 'napalm_scorch_2'] as const;

/** Blit a committed native-1× PixelLab decal (`plDecalsData.ts`) nearest ×2 into a 2× sprite (crisp 1× art pixels). */
function paintPlDecal2x(px: Px2x, id: PlDecalId): void {
  const d = PL_DECALS[id];
  const rgba = decodePlDecal(id);
  for (let y = 0; y < d.h; y++) {
    for (let x = 0; x < d.w; x++) {
      const o = (y * d.w + x) * 4;
      const a = rgba[o + 3]!;
      if (!a) continue;
      const hex = (rgba[o]! << 16) | (rgba[o + 1]! << 8) | rgba[o + 2]!;
      px.set(2 * x, 2 * y, hex, a);
      px.set(2 * x + 1, 2 * y, hex, a);
      px.set(2 * x, 2 * y + 1, hex, a);
      px.set(2 * x + 1, 2 * y + 1, hex, a);
    }
  }
}

const CLOUD_SHADOW_LOBES = [
  [44, 48, 36, 26],
  [76, 40, 32, 24],
  [88, 60, 28, 20],
  [56, 64, 30, 18],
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
          px.set(x, y, hex, alpha);
        }
      } else if (dx < spread - 2 && ((y + phase) % 6) < 2 && hash2d(x, y, 210 + frame) > 0.68) {
        px.set(x, y, WAKE_FOAM_RAMP[0]!, Math.round((1 - y / 21) * 110));
      }
    }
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
  anchorY = 0.5,
): void {
  const px = new Px2x(w, h);
  paint(px);
  out.set(id, px.finalize(id, layer, 0.5, anchorY, 2));
}

export function bakeTerrainAndFxSprites2x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // L0 — Clouds & Biome L2c Ambient Particles
  bake(out, 'cloud_shadow_0', 128, 96, 'L0_Terrain', paintCloudShadow2x);
  for (const id of CLOUD_WISP_IDS) bake(out, id, 128, 96, 'L0_Terrain', (px) => paintPlDecal2x(px, id));
  bake(out, 'fx_l2c_sea_spray', 32, 16, 'L0_Terrain', paintL2cSeaSpray2x);
  bake(out, 'fx_l2c_ember', 12, 12, 'L0_Terrain', paintL2cEmber2x);
  bake(out, 'fx_l2c_dust_streak', 48, 12, 'L0_Terrain', paintL2cDustStreak2x);
  bake(out, 'fx_l2c_snow_mote', 16, 16, 'L0_Terrain', paintL2cSnowMote2x);
  bake(out, 'fx_l2c_mach_cirrus', 64, 20, 'L0_Terrain', paintL2cMachCirrus2x);

  // L1 — Napalm scorch decals & Naval sea wakes
  for (const id of NAPALM_SCORCH_IDS) bake(out, id, 48, 48, 'L1_GroundFX', (px) => paintPlDecal2x(px, id));
  bake(out, 'fx_sea_wake_0', 44, 20, 'L1_GroundFX', (px) => paintSeaWake2x(px, 0), 0.85);
  bake(out, 'fx_sea_wake_1', 44, 20, 'L1_GroundFX', (px) => paintSeaWake2x(px, 1), 0.85);

  // L2 — Missing-sprite hazard-striped fallback placeholder (16×16 logical @ 2×)
  bake(out, 'sprite_missing_placeholder', 32, 32, 'L2_GroundUnits', paintMissingSpritePlaceholder2x);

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
      bake(out, `bullet_enemy_${shape}${suffix}`, w, h, 'L6_EnemyBullets', (px) => paintEnemyBullet2x(px, shape, 2, f));
      bake(out, `bullet_enemy_${shape}_hc${suffix}`, hcW, hcH, 'L6_EnemyBullets', (px) => paintEnemyBullet2x(px, shape, 4, f));
    }
  }

  return out;
}
