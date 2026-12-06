/**
 * Fire Sharker v0.4 — Biome-Specific 2× Hi-Bit `L0_Terrain` Prop Bakery (`propsS2S6.ts`).
 *
 * ZERO PixiJS / DOM imports — pure deterministic `Px2x` typed-array bakery safe for headless Vitest.
 *
 * All sprites are authored on `L0_Terrain` with NO Silhouette and NO Emissive (`0 B` extra VRAM,
 * shelf-packed directly into existing free space on Core `1024×1024` & Sector 2–6 `1024×512` Albedo
 * pages!). Every pixel strictly obeys `TERRAIN_LIMITS` (`S <= 0.45, V <= 0.48`) and `0` forbidden-band
 * hits raw AND across all 4 CVD/HC matrices (`deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`).
 *
 * Sprite IDs match `TerrainRibbon.resolveStampSpriteCandidates()` verbatim:
 *  - Shared S2/S4 Palms (Core Albedo, `0 B` extra VRAM):
 *      `prop_s2_palm_0`, `prop_s2_palm_1`, `prop_s2_palm_char`
 *  - Sector 2 Azure Armada Naval Landmarks:
 *      `prop_rock_0` (offshore radar tower / channel buoy), `prop_rock_1` (docked escort barge / pier)
 *  - Sector 3 Foundry Rail Corridor:
 *      `prop_s3_gantry_0`, `prop_s3_gantry_1`, `prop_s3_vat_0`, `prop_s3_vat_1`
 *  - Sector 4 Scorched Dune Bastion:
 *      `prop_s4_ruin_0`, `prop_s4_ruin_1`
 *  - Sector 5 Frostbound Perimeter:
 *      `prop_s5_ice_spire_0`, `prop_s5_ice_spire_1`, `prop_s5_ice_spire_shatter` (jagged ice rubble, NEVER wood!)
 *  - Sector 6 Sky Citadel "Otakebi":
 *      `prop_s6_pylon_0`, `prop_s6_pylon_1`, `prop_s6_arch_0`, `prop_s6_arch_1`
 */
import { BIOME_THEMES } from '../../biomes';
import { V03_LIVING } from '../../palette';
import {
  Px2x,
  bayer4,
  clamp,
  hash2d,
  pickRampHex,
  type BakeOptions,
  type BakedSprite2x,
  type MaterialRamp,
} from './px2x';

const P_S2 = BIOME_THEMES.ocean_fleet.palette;
const P_S3 = BIOME_THEMES.iron_rail.palette;
const P_S4 = BIOME_THEMES.sun_canyon.palette;
const P_S5 = BIOME_THEMES.arctic_citadel.palette;
const P_S6 = BIOME_THEMES.sky_armada.palette;

const SHADOW_HEX = 0x10181b;

// ─────────────────────────────────────────────────────────────────────────────
// Audited Terrain-Safe Material Ramps (every swatch S <= 0.45, V <= 0.48, 0 CVD hits)
// ─────────────────────────────────────────────────────────────────────────────

const PALM_FROND_RAMP: MaterialRamp = [
  P_S2.canopyFloor,
  P_S2.canopyDeep,
  P_S2.canopyMid,
  P_S2.canopyTop,
  P_S2.canopyHi,
  P_S2.canopyTip,
];
const PALM_TRUNK_RAMP: MaterialRamp = [
  P_S4.cliffDark,
  P_S4.baseDark,
  P_S4.baseMid,
  P_S4.baseLight,
];
const S2_STEEL_RAMP: MaterialRamp = [P_S2.structDark, P_S2.structMid, P_S2.structDeck, P_S2.structHi];
const S2_ROCK_RAMP: MaterialRamp = [P_S2.cliffDark, P_S2.cliffMid, P_S2.cliffLight, P_S2.cliffHi];
const S3_STEEL_RAMP: MaterialRamp = [P_S3.structDark, P_S3.structMid, P_S3.structDeck, P_S3.structHi];
const S3_RUST_RAMP: MaterialRamp = [P_S3.deepWater, P_S3.midWater, P_S3.shallowWater, P_S3.accentRust];
const S4_STONE_RAMP: MaterialRamp = [P_S4.cliffDark, P_S4.cliffMid, P_S4.cliffLight, P_S4.cliffHi];
const S4_SAND_RAMP: MaterialRamp = [P_S4.baseDeep, P_S4.baseDark, P_S4.baseMid, P_S4.baseLight, P_S4.baseHi];
const S5_ICE_RAMP: MaterialRamp = [P_S5.cliffDark, P_S5.baseDark, P_S5.baseMid, P_S5.baseLight, P_S5.baseHi];
const S5_METAL_RAMP: MaterialRamp = [P_S5.structDark, P_S5.structMid, P_S5.structDeck, P_S5.structHi];
const S6_METAL_RAMP: MaterialRamp = [P_S6.structDark, P_S6.structMid, P_S6.structDeck, P_S6.structHi];
const S6_BRASS_RAMP: MaterialRamp = [P_S6.cliffDark, P_S6.accentRust, P_S6.roadMark, P_S6.sunTint];

function shouldBakeId(id: string, opts?: BakeOptions): boolean {
  if (opts?.onlyIds && !opts.onlyIds.has(id)) return false;
  if (opts?.excludeIds && opts.excludeIds.has(id)) return false;
  return true;
}

function bakeProp(
  out: Map<string, BakedSprite2x>,
  id: string,
  w: number,
  h: number,
  paint: (px: Px2x) => void,
  opts?: BakeOptions,
): void {
  if (!shouldBakeId(id, opts)) return;
  const includeNormals = opts?.includeNormals ?? false;
  const px = new Px2x(w, h, includeNormals);
  paint(px);
  out.set(id, px.finalize(id, 'L0_Terrain', 0.5, 0.5, 2, includeNormals));
}

/** Paint a subtle directional SE drop shadow underneath a circular/elliptical silhouette. */
function paintDropShadow(px: Px2x, cx: number, cy: number, rx: number, ry: number, alpha = 128): void {
  const x0 = Math.max(0, Math.floor(cx - rx - 1));
  const x1 = Math.min(px.w - 1, Math.ceil(cx + rx + 1));
  const y0 = Math.max(0, Math.floor(cy - ry - 1));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + ry + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / Math.max(1, rx);
      const dy = (y - cy) / Math.max(1, ry);
      const d = Math.hypot(dx, dy);
      if (d <= 0.86) {
        px.set(x, y, SHADOW_HEX, alpha, 0.05);
      } else if (d <= 1.0 && bayer4(x, y) < 0.52) {
        px.set(x, y, SHADOW_HEX, Math.round(alpha * 0.55), 0.04);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared S2 / S4 Fronded Palm Props (`prop_s2_palm_0`, `prop_s2_palm_1`, `prop_s2_palm_char`)
// ─────────────────────────────────────────────────────────────────────────────

function paintPalmCluster(px: Px2x, variant: 0 | 1): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  const centers: readonly (readonly [number, number, number, number])[] =
    variant === 0
      ? [[cx - 1, cy - 1, 18.5, 7]]
      : [
          [cx - 6, cy - 4, 13.5, 6],
          [cx + 6, cy + 4, 12.5, 6],
        ];

  // 1. SE cast shadow for every palm head
  for (const [ox, oy, rad] of centers) {
    paintDropShadow(px, ox + 4.5, oy + 5.0, rad * 0.86, rad * 0.82, 130);
  }

  // 2. Curved serrated star-fronds radiating from each crown
  for (let cIdx = 0; cIdx < centers.length; cIdx++) {
    const [ox, oy, rad, frondCount] = centers[cIdx]!;
    const phase = variant === 0 ? 0.28 : cIdx === 0 ? 0.15 : 0.72;

    // Slight visible curved trunk base peeking out toward SE
    for (let t = 0; t <= 7; t++) {
      const tx = ox + t * 0.45;
      const ty = oy + t * 0.55;
      const tr = 2.4 - t * 0.12;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx + dy * dy <= tr * tr) {
            const lit = dx * -0.6 + dy * -0.7;
            const hex = pickRampHex(PALM_TRUNK_RAMP, clamp(0.45 + lit * 0.25, 0, 1), tx + dx, ty + dy);
            px.set(tx + dx, ty + dy, hex, 255, 0.38);
          }
        }
      }
    }

    // Paint each arching serrated frond
    for (let f = 0; f < frondCount; f++) {
      const baseAng = (f * Math.PI * 2) / frondCount + phase + (hash2d(f, cIdx, 19) - 0.5) * 0.18;
      const cosA = Math.cos(baseAng);
      const sinA = Math.sin(baseAng);
      const perpX = -sinA;
      const perpY = cosA;
      const fLen = rad * (0.86 + hash2d(f, cIdx, 31) * 0.2);

      for (let s = 2; s <= fLen; s += 0.65) {
        const u = s / fLen;
        // Slight drooping curve along the frond axis
        const droop = Math.sin(u * Math.PI) * 1.6 * (f % 2 === 0 ? 1 : -1);
        const fx = ox + cosA * s + perpX * droop;
        const fy = oy + sinA * s + perpY * droop;

        // Serrated leaflet half-width (tapers sharply at tip and base)
        const env = Math.sin(u * Math.PI);
        const serrate = 0.72 + 0.28 * Math.sin(s * 1.85);
        const halfW = (3.4 + (variant === 0 ? 0.7 : 0)) * env * serrate;

        for (let w = -Math.ceil(halfW); w <= Math.ceil(halfW); w++) {
          if (Math.abs(w) > halfW) continue;
          const gx = Math.round(fx + perpX * w);
          const gy = Math.round(fy + perpY * w);
          if (!px.inBounds(gx, gy)) continue;

          // Directional sunlight from top-left + raised spine ridge along w === 0
          const dirLight = (cosA * -0.62 + sinA * -0.78) * 0.34;
          const ridge = (1 - Math.abs(w) / Math.max(0.8, halfW)) * 0.36;
          const crownBoost = (1 - u * 0.45) * 0.22;
          const shade = clamp(0.28 + dirLight + ridge + crownBoost + (hash2d(gx, gy, 7) - 0.5) * 0.08, 0, 1);
          const hex = pickRampHex(PALM_FROND_RAMP, shade, gx, gy);
          px.set(gx, gy, hex, 255, 0.55 + ridge * 0.35);
        }
      }
    }

    // Central crown hub + coconut/date cluster
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= 3.1) {
          const lit = clamp(0.58 - dx * 0.14 - dy * 0.16, 0, 1);
          const hex =
            d < 1.6
              ? pickRampHex(PALM_TRUNK_RAMP, lit, ox + dx, oy + dy)
              : pickRampHex(PALM_FROND_RAMP, clamp(0.45 + lit * 0.45, 0, 1), ox + dx, oy + dy);
          px.set(ox + dx, oy + dy, hex, 255, 0.85);
        }
      }
    }
  }
}

function paintPalmCharred(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;
  // Scorched ash scatter ring
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const rag = Math.sin(ang * 7 + 0.6) * 2.4;
      if (d <= 15.5 + rag && d > 5.0) {
        const falloff = 1 - (d - 5.0) / Math.max(3, 11.0 + rag);
        const alpha = Math.round(clamp(falloff, 0, 1) * 168);
        if (alpha > 18) {
          const hex = hash2d(x >> 1, y >> 1, 5) > 0.55 ? V03_LIVING.huskMid : V03_LIVING.huskDark;
          px.set(x, y, hex, alpha, 0.12);
        }
      }
    }
  }
  // Fallen charred frond splinters
  for (let i = 0; i < 4; i++) {
    const ang = i * 1.55 + 0.4;
    for (let s = 4; s <= 13; s += 0.8) {
      const sx = cx + Math.cos(ang) * s;
      const sy = cy + Math.sin(ang) * s;
      px.set(sx, sy, s < 8 ? V03_LIVING.huskRim : V03_LIVING.huskDark, 235, 0.25);
      px.set(sx + 1, sy, V03_LIVING.huskMid, 210, 0.22);
    }
  }
  // Jagged burnt palm stump core
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy);
      const rag = Math.sin(Math.atan2(dy, dx) * 5) * 1.2;
      if (d <= 5.2 + rag) {
        const lit = dx * -0.6 + dy * -0.7 > 0;
        const hex = d < 2.2 ? P_S2.accentRust : lit ? V03_LIVING.huskRim : V03_LIVING.huskDark;
        px.set(cx + dx, cy + dy, hex, 255, 0.5);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 2 — Naval Landmarks (`prop_rock_0` radar buoy/tower, `prop_rock_1` escort barge)
// ─────────────────────────────────────────────────────────────────────────────

function paintS2RadarTower(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  // Water foam collar + SE cast shadow
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= 13.5 && d <= 17.5) {
        const wave = Math.sin(Math.atan2(y - cy, x - cx) * 6);
        if (d < 15.5 || wave > 0.1) {
          px.set(x, y, d < 15.2 ? P_S2.waterFoam : P_S2.waterLight, 150, 0.08);
        }
      }
    }
  }
  paintDropShadow(px, cx + 4, cy + 4.5, 13.5, 13.5, 135);

  // Octagonal concrete offshore caisson base
  px.bevelPlate(cx - 12, cy - 12, 24, 24, S2_ROCK_RAMP, 3, 0.45, 4);
  // Corner mooring bollards
  for (const [bx, by] of [
    [cx - 9, cy - 9],
    [cx + 8, cy - 9],
    [cx - 9, cy + 8],
    [cx + 8, cy + 8],
  ] as const) {
    px.rect(bx - 1, by - 1, 3, 3, P_S2.structDark, 255, 0.65);
    px.set(bx - 1, by - 1, P_S2.structHi, 255, 0.72);
  }
  // Riveted steel octagonal radar deckhouse
  px.bevelPlate(cx - 8, cy - 8, 16, 16, S2_STEEL_RAMP, 2, 0.68, 8);
  // Lattice mast cross-struts
  for (let i = -6; i <= 6; i++) {
    px.set(cx + i, cy + i, P_S2.structDark, 255, 0.76);
    px.set(cx + i, cy - i, P_S2.structDark, 255, 0.76);
  }
  // Top-down rotating naval radar bar & central radome hub
  px.bevelPlate(cx - 10, cy - 2, 20, 4, S2_STEEL_RAMP, 1, 0.88, 12);
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (dx * dx + dy * dy <= 9) {
        const lit = clamp(0.65 - dx * 0.14 - dy * 0.16, 0, 1);
        px.set(cx + dx, cy + dy, pickRampHex(S2_STEEL_RAMP, lit, cx + dx, cy + dy), 255, 0.94);
      }
    }
  }
  // Muted maritime beacon cap (palette-law safe accentRust / roadMark)
  px.rect(cx - 1, cy - 1, 2, 2, P_S2.roadMark, 255, 0.98);
}

function paintS2EscortBarge(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  // Subtle moored wake & SE hull shadow
  paintDropShadow(px, cx + 4, cy + 4, 12.5, 22.5, 138);
  for (let y = 4; y < px.h - 4; y++) {
    const edge = Math.abs(y - cy) > 19 ? 9 : 13;
    if (bayer4(Math.round(cx - edge), y) < 0.55) {
      px.set(cx - edge, y, P_S2.waterFoam, 145, 0.06);
      px.set(cx + edge, y, P_S2.waterLight, 120, 0.06);
    }
  }

  // Tapered barge hull with armored gunwales
  for (let y = 5; y < px.h - 5; y++) {
    const dy = Math.abs(y - cy);
    const halfW = dy > 16 ? Math.max(4, 11 - (dy - 16) * 1.1) : 11;
    for (let x = Math.round(cx - halfW); x <= Math.round(cx + halfW); x++) {
      const distEdge = halfW - Math.abs(x - cx);
      let hex: number;
      if (distEdge < 1.3 || dy > 21.2) {
        hex = x < cx ? P_S2.structHi : P_S2.structDark;
      } else {
        const shade = clamp(0.46 - (x - cx) * 0.025 - (y - cy) * 0.008 + (hash2d(x, y, 13) - 0.5) * 0.14, 0, 1);
        hex = pickRampHex(S2_STEEL_RAMP, shade, x, y);
      }
      px.set(x, y, hex, 255, 0.55);
    }
  }

  // Twin armored cargo deck hatches + rust wear streaks
  px.bevelPlate(cx - 7, cy - 14, 14, 11, S2_STEEL_RAMP, 2, 0.72, 6);
  px.bevelPlate(cx - 7, cy + 1, 14, 11, S2_STEEL_RAMP, 2, 0.72, 6);
  px.rect(cx - 5, cy - 9, 10, 1, P_S2.structDark, 255, 0.65);
  px.rect(cx - 5, cy + 6, 10, 1, P_S2.structDark, 255, 0.65);
  // Aft pilot bridge wheelhouse
  px.bevelPlate(cx - 6, cy + 14, 12, 6, S2_ROCK_RAMP, 1, 0.85, 8);
  px.rect(cx - 4, cy + 15, 8, 2, P_S2.accentRust, 255, 0.88);
  // Bow hazard mooring stripe
  px.rect(cx - 4, cy - 18, 8, 2, P_S2.roadMark, 255, 0.76);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 3 — Foundry Gantry Cranes & Smelter Vats
// ─────────────────────────────────────────────────────────────────────────────

function paintS3Gantry(px: Px2x, variant: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;

  // Cast shadow below overhead beam
  px.rect(5, cy + 7, w - 7, 10, SHADOW_HEX, 132, 0.05);

  // Heavy anchor support stanchions at both ends
  px.bevelPlate(2, 4, 10, h - 10, S3_STEEL_RAMP, 2, 0.72, 8);
  px.bevelPlate(w - 12, 4, 10, h - 10, S3_STEEL_RAMP, 2, 0.72, 8);

  // Main upper & lower riveted crane box-girders
  px.bevelPlate(4, 6, w - 8, 6, S3_STEEL_RAMP, 1, 0.85, 10);
  px.bevelPlate(4, h - 14, w - 8, 6, S3_STEEL_RAMP, 1, 0.85, 10);

  // Cross-braced diagonal lattice struts between girders
  for (let x = 12; x < w - 12; x++) {
    const phase = (x - 12) % 10;
    const yDiag1 = 12 + Math.floor((phase / 10) * (h - 26));
    const yDiag2 = h - 15 - Math.floor((phase / 10) * (h - 26));
    px.set(x, yDiag1, P_S3.structHi, 255, 0.76);
    px.set(x, yDiag1 + 1, P_S3.structDark, 255, 0.72);
    px.set(x, yDiag2, P_S3.structMid, 255, 0.74);
  }

  // Caution stripe bands near crane stanchions (audited pal.roadMark / pal.structDark)
  for (let y = 7; y <= 10; y++) {
    for (let x = 6; x < 14; x++) {
      px.set(x, y, ((x + y) & 3) < 2 ? P_S3.roadMark : P_S3.structDark, 255, 0.88);
    }
    for (let x = w - 14; x < w - 6; x++) {
      px.set(x, y, ((x + y) & 3) < 2 ? P_S3.roadMark : P_S3.structDark, 255, 0.88);
    }
  }

  // Central hoist trolley carriage (variant 0: centered winch; variant 1: twin jib hoists)
  const trolleyXs = variant === 0 ? [w * 0.5] : [w * 0.34, w * 0.66];
  for (const tx of trolleyXs) {
    px.bevelPlate(tx - 6, 8, 12, h - 18, S3_STEEL_RAMP, 2, 0.92, 12);
    px.rect(tx - 3, cy - 3, 6, 4, P_S3.accentRust, 255, 0.95);
    px.rect(tx - 2, cy - 2, 4, 2, P_S3.roadMark, 255, 0.96);
  }
}

function paintS3Vat(px: Px2x, variant: 0 | 1): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  if (variant === 0) {
    // Cylindrical smelter crucible vat with glowing recessed slag-pot lid (S <= 0.43, V <= 0.46)
    paintDropShadow(px, cx + 4, cy + 4.5, 18.5, 18.5, 136);
    // Steel baseplate ring & 4 conduit feeder pipes
    px.bevelPlate(cx - 19, cy - 3, 38, 6, S3_STEEL_RAMP, 1, 0.5, 6);
    px.bevelPlate(cx - 3, cy - 19, 6, 38, S3_STEEL_RAMP, 1, 0.5, 6);

    for (let y = 0; y < px.h; y++) {
      for (let x = 0; x < px.w; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d > 17.5) continue;
        const lit = clamp(0.55 - (dx / 17.5) * 0.38 - (dy / 17.5) * 0.42, 0, 1);
        if (d > 14.5) {
          // Outer riveted steel collar
          const hex = pickRampHex(S3_STEEL_RAMP, lit, x, y);
          px.set(x, y, hex, 255, 0.72);
        } else if (d > 11.2) {
          // Inner sloped crucible rim
          const hex = pickRampHex(S3_STEEL_RAMP, clamp(lit * 0.78 + 0.14, 0, 1), x, y);
          px.set(x, y, hex, 255, 0.85);
        } else {
          // Recessed molten-slag inspection pool (strictly audited pal.water* / accentRust, S <= 0.43!)
          const ripple = Math.sin(d * 0.85) * 0.16;
          const hex = pickRampHex(S3_RUST_RAMP, clamp(0.86 - (d / 11.2) * 0.58 + ripple, 0, 1), x, y);
          px.set(x, y, hex, 255, 0.62);
        }
      }
    }
    // Crossbar lid grate over the crucible
    px.rect(cx - 12, cy - 1, 24, 2, P_S3.structDark, 255, 0.9);
    px.rect(cx - 1, cy - 12, 2, 24, P_S3.structDark, 255, 0.9);
    px.rect(cx - 12, cy - 2, 24, 1, P_S3.structHi, 255, 0.92);
  } else {
    // Twin industrial foundry cooling towers / exhaust stacks on riveted steel deckplate
    paintDropShadow(px, cx + 4, cy + 4, 19, 15, 134);
    px.bevelPlate(4, 9, px.w - 8, px.h - 18, S3_STEEL_RAMP, 2, 0.48, 6);
    for (const sx of [cx - 9, cx + 9]) {
      for (let dy = -10; dy <= 10; dy++) {
        for (let dx = -10; dx <= 10; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > 9.5) continue;
          const lit = clamp(0.54 - (dx / 9.5) * 0.4 - (dy / 9.5) * 0.4, 0, 1);
          if (d > 6.5) {
            px.set(sx + dx, cy + dy, pickRampHex(S3_STEEL_RAMP, lit, sx + dx, cy + dy), 255, 0.84);
          } else if (d > 4.2) {
            px.set(sx + dx, cy + dy, P_S3.baseDeep, 255, 0.52);
          } else {
            // Recessed turbine fan blades inside stack
            const blade = Math.abs(Math.sin(Math.atan2(dy, dx) * 3)) > 0.55;
            px.set(sx + dx, cy + dy, blade ? P_S3.structMid : P_S3.troughWater ?? P_S3.baseDeep, 255, 0.45);
          }
        }
      }
    }
    // Connecting overhead steam header pipe
    px.bevelPlate(cx - 9, cy - 2, 18, 4, S3_RUST_RAMP, 1, 0.92, 6);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 4 — Sandstone Desert Ruins & Boulders (`prop_s4_ruin_0`, `prop_s4_ruin_1`)
// ─────────────────────────────────────────────────────────────────────────────

function paintS4Ruin(px: Px2x, variant: 0 | 1): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  if (variant === 0) {
    // Weathered stepped sandstone colonnade pillars & broken architrave lintel
    paintDropShadow(px, cx + 4.5, cy + 5, 17, 15, 132);
    // Drifting sand apron around base
    for (let y = 6; y < px.h - 4; y++) {
      for (let x = 4; x < px.w - 4; x++) {
        const d = Math.hypot((x - cx) / 18, (y - cy) / 15);
        if (d < 1.0 && bayer4(x, y) < (1 - d) * 1.35) {
          px.set(x, y, pickRampHex(S4_SAND_RAMP, clamp(0.55 - (x - cx) * 0.02, 0, 1), x, y), 220, 0.2);
        }
      }
    }
    // Stepped stone plinth
    px.bevelPlate(cx - 15, cy - 11, 30, 22, S4_STONE_RAMP, 3, 0.5, 4);
    // Twin weathered stone pillars + cracked top lintel
    px.bevelPlate(cx - 12, cy - 9, 8, 18, S4_STONE_RAMP, 2, 0.78, 6);
    px.bevelPlate(cx + 4, cy - 9, 8, 14, S4_STONE_RAMP, 2, 0.76, 6);
    px.bevelPlate(cx - 13, cy - 10, 22, 6, S4_STONE_RAMP, 2, 0.9, 6);
    // Eroded masonry fissures
    for (let x = cx - 8; x <= cx + 6; x++) {
      if ((x & 3) === 0) px.set(x, cy - 7, P_S4.cliffDark, 255, 0.65);
    }
    px.rect(cx + 5, cy + 7, 5, 4, P_S4.cliffMid, 255, 0.42);
    px.set(cx + 5, cy + 7, P_S4.cliffHi, 255, 0.48);
  } else {
    // Carved sandstone monolith cluster & desert boulders
    paintDropShadow(px, cx + 4.5, cy + 4.5, 16, 15, 132);
    const rocks: readonly (readonly [number, number, number, number])[] = [
      [cx - 5, cy - 3, 11.5, 10.0],
      [cx + 8, cy + 3, 8.5, 7.5],
      [cx - 8, cy + 9, 6.5, 5.5],
    ];
    for (let rIdx = 0; rIdx < rocks.length; rIdx++) {
      const [rx, ry, radX, radY] = rocks[rIdx]!;
      for (let y = Math.floor(ry - radY - 2); y <= Math.ceil(ry + radY + 2); y++) {
        for (let x = Math.floor(rx - radX - 2); x <= Math.ceil(rx + radX + 2); x++) {
          if (!px.inBounds(x, y)) continue;
          const dx = (x - rx) / radX;
          const dy = (y - ry) / radY;
          const ang = Math.atan2(dy, dx);
          // Faceted angular sandstone outcrop profile
          const facet = 1 + 0.14 * Math.cos(ang * 5 + rIdx * 1.9);
          const d = Math.hypot(dx, dy) / facet;
          if (d > 1.0) continue;
          const strata = Math.sin((y + x * 0.3) * 0.42) * 0.14;
          const shade = clamp(0.56 - dx * 0.34 - dy * 0.38 + (1 - d) * 0.24 + strata, 0, 1);
          px.set(x, y, pickRampHex(S4_STONE_RAMP, shade, x, y), 255, 0.45 + (1 - d) * 0.45);
        }
      }
    }
    // Sun-bleached cap highlight along top-left ridge
    px.rect(cx - 9, cy - 8, 6, 2, P_S4.baseHi, 255, 0.92);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 5 — Crystalline Ice Spires & Jagged Shattered Ice Rubble (ZERO WOOD!)
// ─────────────────────────────────────────────────────────────────────────────

function paintIceCrystal(px: Px2x, cx: number, cy: number, halfW: number, halfH: number, tilt: number): void {
  const y0 = Math.max(0, Math.floor(cy - halfH));
  const y1 = Math.min(px.h - 1, Math.ceil(cy + halfH));
  for (let y = y0; y <= y1; y++) {
    const u = (y - (cy - halfH)) / Math.max(1, halfH * 2); // 0 = apex, 1 = base
    const span = u < 0.72 ? (u / 0.72) * halfW : ((1 - u) / 0.28) * halfW;
    const center = cx + (0.5 - u) * tilt;
    const x0 = Math.max(0, Math.floor(center - span));
    const x1 = Math.min(px.w - 1, Math.ceil(center + span));
    for (let x = x0; x <= x1; x++) {
      // Crisp left (sunlit) vs right (shadowed) crystalline facet split along the ridge spine
      const rel = (x - center) / Math.max(1, span);
      let shade: number;
      if (Math.abs(rel) < 0.16) {
        shade = 0.94 - u * 0.18; // razor specular crystal ridge
      } else if (rel < 0) {
        shade = clamp(0.84 + rel * 0.22 - u * 0.22, 0.35, 1);
      } else {
        shade = clamp(0.42 - rel * 0.3 - u * 0.18, 0.05, 0.6);
      }
      px.set(x, y, pickRampHex(S5_ICE_RAMP, shade, x, y, 0.16), 255, 0.5 + (1 - Math.abs(rel)) * 0.45);
    }
  }
}

function paintS5IceSpire(px: Px2x, variant: 0 | 1): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  paintDropShadow(px, cx + 4.5, cy + 5.5, 13.5, 17, 138);

  if (variant === 0) {
    // Sharp faceted triple-crystal glacier spire cluster
    paintIceCrystal(px, cx - 8, cy + 4, 6.5, 12, -3);
    paintIceCrystal(px, cx + 8, cy + 5, 6.0, 11, 4);
    paintIceCrystal(px, cx, cy - 1, 9.5, 20, -2);
    // Frost rim glints at crystal peaks
    px.set(cx - 1, cy - 19, P_S5.baseHi, 255, 0.98);
    px.set(cx - 9, cy - 6, P_S5.baseHi, 255, 0.92);
  } else {
    // Frost-encrusted arctic radar pylon rising out of jagged crystalline ice shards
    paintIceCrystal(px, cx - 9, cy + 5, 6.5, 12, -4);
    paintIceCrystal(px, cx + 9, cy + 6, 6.0, 11, 3);
    // Armored frost-dusted pylon plinth & mast
    px.bevelPlate(cx - 7, cy - 3, 14, 15, S5_METAL_RAMP, 2, 0.68, 8);
    px.bevelPlate(cx - 3, cy - 17, 6, 16, S5_METAL_RAMP, 1, 0.82, 10);
    // Crossed frost-encrusted radar antenna arms
    px.rect(cx - 10, cy - 13, 20, 2, P_S5.structHi, 255, 0.88);
    px.rect(cx - 7, cy - 9, 14, 2, P_S5.baseHi, 255, 0.86);
    px.rect(cx - 2, cy - 18, 4, 3, P_S5.roadMark, 255, 0.95);
    // Foreground crystal shard clasping the pylon base
    paintIceCrystal(px, cx + 2, cy + 9, 5.5, 8.5, 2);
  }
}

function paintS5IceSpireShatter(px: Px2x): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  // Fractured frost/ice-dust blast halo (strictly cool glacier palette — ZERO wood/ash!)
  for (let y = 0; y < px.h; y++) {
    for (let x = 0; x < px.w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const jag = Math.sin(ang * 8 + 0.5) * 2.5;
      if (d <= 16.5 + jag) {
        const falloff = 1 - d / (17 + jag);
        if (bayer4(x, y) < falloff * 0.85) {
          px.set(x, y, d < 8 ? P_S5.cliffDark : P_S5.baseDeep, Math.round(falloff * 175), 0.14);
        }
      }
    }
  }

  // Jagged shattered crystalline ice shards scattered radially
  const shards: readonly (readonly [number, number, number, number, number])[] = [
    [cx - 7, cy - 5, 5.5, 4.5, -3],
    [cx + 6, cy - 6, 5.0, 4.0, 4],
    [cx + 7, cy + 6, 5.5, 5.0, 3],
    [cx - 6, cy + 7, 5.0, 4.5, -4],
    [cx, cy + 1, 6.5, 4.0, 2],
  ];
  for (const [sx, sy, hw, hh, tilt] of shards) {
    paintIceCrystal(px, sx, sy, hw, hh, tilt);
  }
  // Sharp fractured bright frost splinters
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + 0.35;
    const dist = 10 + (i % 3) * 2;
    const sx = Math.round(cx + Math.cos(ang) * dist);
    const sy = Math.round(cy + Math.sin(ang) * dist);
    px.set(sx, sy, P_S5.baseHi, 240, 0.55);
    px.set(sx + 1, sy, P_S5.baseMid, 220, 0.45);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sector 6 — Sky Citadel Deck Pylons & Aerial Buttress Arches
// ─────────────────────────────────────────────────────────────────────────────

function paintS6Pylon(px: Px2x, variant: 0 | 1): void {
  const cx = px.w * 0.5;
  const cy = px.h * 0.5;

  paintDropShadow(px, cx + 4.5, cy + 5, 13, 18, 136);

  if (variant === 0) {
    // Sky Citadel communications spire & armored antenna mast
    px.bevelPlate(cx - 11, cy - 6, 22, 22, S6_METAL_RAMP, 3, 0.65, 8);
    // Brass base trim rails
    px.rect(cx - 10, cy - 5, 20, 2, P_S6.roadMark, 255, 0.72);
    px.rect(cx - 10, cy + 13, 20, 2, P_S6.accentRust, 255, 0.7);
    // Tapered central spire shaft
    px.bevelPlate(cx - 4, cy - 18, 8, 28, S6_METAL_RAMP, 2, 0.84, 12);
    // Twin cross-antenna arrays
    px.bevelPlate(cx - 13, cy - 13, 26, 3, S6_BRASS_RAMP, 1, 0.9, 10);
    px.bevelPlate(cx - 9, cy - 6, 18, 3, S6_METAL_RAMP, 1, 0.88, 8);
    // Top beacon cap (palette-law safe sunTint)
    px.rect(cx - 2, cy - 20, 4, 4, P_S6.sunTint, 255, 0.96);
    px.set(cx - 2, cy - 20, P_S6.roadMark, 255, 0.98);
  } else {
    // Dorsal citadel stabilizer fin / energy-conduit truss tower
    px.bevelPlate(cx - 12, cy - 14, 24, 28, S6_METAL_RAMP, 3, 0.68, 8);
    // Recessed turbine/conduit core slot
    px.rect(cx - 6, cy - 9, 12, 18, P_S6.roadDark, 255, 0.45);
    for (let y = cy - 7; y <= cy + 7; y += 4) {
      px.rect(cx - 4, y, 8, 2, P_S6.waterLight, 255, 0.78);
    }
    // Swept brass dorsal ridge ribs
    px.bevelPlate(cx - 14, cy - 3, 28, 6, S6_BRASS_RAMP, 1, 0.9, 10);
    px.rect(cx - 2, cy - 11, 4, 22, P_S6.structHi, 255, 0.92);
  }
}

function paintS6Arch(px: Px2x, variant: 0 | 1): void {
  const w = px.w;
  const h = px.h;
  const cy = h * 0.5;

  // Cast shadow onto flight deck below arch
  px.rect(6, cy + 6, w - 8, 12, SHADOW_HEX, 134, 0.05);

  // Heavy beveled port & starboard buttress piers
  px.bevelPlate(2, 4, 13, h - 10, S6_METAL_RAMP, 2, 0.76, 10);
  px.bevelPlate(w - 15, 4, 13, h - 10, S6_METAL_RAMP, 2, 0.76, 10);

  // Overhead armored flying-arch truss span
  px.bevelPlate(6, 6, w - 12, 10, S6_METAL_RAMP, 2, 0.88, 12);
  px.bevelPlate(10, h - 16, w - 20, 6, S6_METAL_RAMP, 1, 0.82, 8);

  // Brass dorsal rib trim & glowing flight-guide beacons (strictly palette-law safe!)
  px.rect(12, 9, w - 24, 2, P_S6.roadMark, 255, 0.92);
  if (variant === 0) {
    // Diagonal rib trusses & twin deck guide lights
    for (let x = 16; x < w - 16; x += 8) {
      px.rect(x, 16, 2, h - 32, P_S6.structHi, 255, 0.8);
      px.rect(x + 2, 16, 2, h - 32, P_S6.structDark, 255, 0.72);
    }
    px.rect(w * 0.5 - 12, 8, 4, 4, P_S6.sunTint, 255, 0.96);
    px.rect(w * 0.5 + 8, 8, 4, 4, P_S6.sunTint, 255, 0.96);
  } else {
    // Central dorsal launch-frame command pod with coolant vents
    px.bevelPlate(w * 0.5 - 10, 5, 20, h - 14, S6_BRASS_RAMP, 2, 0.92, 10);
    px.rect(w * 0.5 - 6, cy - 4, 12, 6, P_S6.roadDark, 255, 0.75);
    px.rect(w * 0.5 - 4, cy - 2, 8, 2, P_S6.waterLight, 255, 0.88);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public Per-Pack Sub-Bakers (0 B Extra VRAM!)
// ─────────────────────────────────────────────────────────────────────────────

/** Shared S2/S4 palm props baked into Core Albedo (`0 B` extra VRAM, available on BOTH S2 & S4!). */
export function bakeSharedPalmProps2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_s2_palm_0', 48, 48, (px) => paintPalmCluster(px, 0), opts);
  bakeProp(out, 'prop_s2_palm_1', 48, 48, (px) => paintPalmCluster(px, 1), opts);
  bakeProp(out, 'prop_s2_palm_char', 44, 44, paintPalmCharred, opts);
  return out;
}

/** Sector 2 Azure Armada offshore naval landmark props (`prop_rock_0`, `prop_rock_1`). */
export function bakeSector2Props2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_rock_0', 44, 44, paintS2RadarTower, opts);
  bakeProp(out, 'prop_rock_1', 44, 56, paintS2EscortBarge, opts);
  return out;
}

/** Sector 3 Foundry Rail Corridor overhead gantries & smelter vats. */
export function bakeSector3Props2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_s3_gantry_0', 64, 36, (px) => paintS3Gantry(px, 0), opts);
  bakeProp(out, 'prop_s3_gantry_1', 64, 36, (px) => paintS3Gantry(px, 1), opts);
  bakeProp(out, 'prop_s3_vat_0', 48, 48, (px) => paintS3Vat(px, 0), opts);
  bakeProp(out, 'prop_s3_vat_1', 48, 48, (px) => paintS3Vat(px, 1), opts);
  return out;
}

/** Sector 4 Scorched Dune Bastion sandstone ruins & boulders. */
export function bakeSector4Props2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_s4_ruin_0', 48, 48, (px) => paintS4Ruin(px, 0), opts);
  bakeProp(out, 'prop_s4_ruin_1', 48, 48, (px) => paintS4Ruin(px, 1), opts);
  return out;
}

/** Sector 5 Frostbound Perimeter crystalline ice spires & jagged shattered ice rubble. */
export function bakeSector5Props2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_s5_ice_spire_0', 44, 52, (px) => paintS5IceSpire(px, 0), opts);
  bakeProp(out, 'prop_s5_ice_spire_1', 44, 52, (px) => paintS5IceSpire(px, 1), opts);
  bakeProp(out, 'prop_s5_ice_spire_shatter', 44, 44, paintS5IceSpireShatter, opts);
  return out;
}

/** Sector 6 Sky Citadel deck pylons & aerial buttress arches. */
export function bakeSector6Props2x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  bakeProp(out, 'prop_s6_pylon_0', 40, 52, (px) => paintS6Pylon(px, 0), opts);
  bakeProp(out, 'prop_s6_pylon_1', 44, 48, (px) => paintS6Pylon(px, 1), opts);
  bakeProp(out, 'prop_s6_arch_0', 64, 40, (px) => paintS6Arch(px, 0), opts);
  bakeProp(out, 'prop_s6_arch_1', 64, 40, (px) => paintS6Arch(px, 1), opts);
  return out;
}

/** Bake every S2–S6 biome prop in one map (for full manifest / Palette Law audits). */
export function bakeAllBiomePropsS2S62x(opts?: BakeOptions): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();
  for (const map of [
    bakeSharedPalmProps2x(opts),
    bakeSector2Props2x(opts),
    bakeSector3Props2x(opts),
    bakeSector4Props2x(opts),
    bakeSector5Props2x(opts),
    bakeSector6Props2x(opts),
  ]) {
    for (const [k, v] of map) out.set(k, v);
  }
  return out;
}
