/**
 * Fire Sharker v0.7 — Phase 1 Seat 1E: Weapon-Bound Aircraft Sprite Bakery verification.
 *
 * Covers `src/render/sprites/bakery/weaponPlanes.ts` (dark-launched; wired in Wave 3.1D):
 *  - 50 `plane_<shortKey>_p{1|2}_<bank>` sprites: `L3_AirUnits`, `≤ 56×56`, binary alpha, exact `b0`
 *    mirror symmetry, `b0` mask == `rasterizePlaneMask` (`PLANE_HULLS` parity), bank foreshortening.
 *  - Byte-identical P1/P2 alpha masks → exactly 25 deduplicated Core Silhouette shapes.
 *  - Pairwise centre-aligned `b0` IoU `≤ 0.66` (hard gate `< 0.70`).
 *  - 5-path Palette Law (raw + protanopia + deuteranopia + tritanopia + high-contrast) on all 62 sprites.
 *  - Anti-flatness craft gate and Toaplan detail presence (canopy gleam, emissive accents).
 *  - All 12 absorbed auxiliaries byte-identical to the live Core bake; socket exports ↔ `PLANE_HULLS`.
 *  - Simulated Core Atlas shelf packs (real `createHybridSpriteAtlas`): Wave 3.1D coexistence and
 *    Wave 3.3 contracted manifests both fit 1 Albedo `1024²` + 1 Silhouette `512²` = exact 5.00 MB.
 */
import { describe, expect, it } from 'vitest';
import type { Rectangle } from 'pixi.js';
import {
  PLANE_HULLS,
  PLANE_MAX_SIZE_2X,
  SCHEMATIC_UNITS_PER_LOGICAL_PX,
  rasterizePlaneMask,
} from '@content/planeHulls';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { WeaponId } from '@content/types';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import {
  COLOR_BLIND_MATRICES,
  COLOR_BLIND_MODES,
  applyColorMatrix,
  isInForbiddenBulletBand,
  rgbToHsv,
  type ColorMatrix,
} from '@render/palette';
import {
  ATLAS_GUTTER_PX,
  CORE_ATLAS_PAGE_H,
  CORE_ATLAS_PAGE_W,
  SILHOUETTE_PAGE_H,
  SILHOUETTE_PAGE_W,
  createHybridSpriteAtlas,
  createSilhouetteAtlas,
  needsSilhouetteSprite,
  type AtlasBakedInput,
} from '@render/sprites/atlas';
import { CORE_SPRITE_IDS, bakeCoreSprites, type SpriteId } from '@render/sprites/proceduralBakery';
import type { BakedSprite2x } from '@render/sprites/bakery/px2x';
import {
  BANK_INDICES,
  BANK_SUFFIX,
  BANK_TRANSFORMS,
  PLANE_AUX_SPRITE_IDS,
  PLANE_PROPULSION,
  PLANE_SPRITE_IDS,
  PLANE_WING_POD_SOCKETS,
  bakePlaneAuxiliaries,
  bakeWeaponPlaneSprites2x,
  bakeWeaponPlanes,
  bankSideScale,
  planeBankMask,
  planeSpriteId,
  type BankIdx,
  type PilotIndex,
} from '@render/sprites/bakery/weaponPlanes';

const planes = bakeWeaponPlanes({ includeNormals: false });
const aux = bakePlaneAuxiliaries({ includeNormals: false });
const PILOTS: readonly PilotIndex[] = [0, 1];

function sprite(weaponId: WeaponId, pilot: PilotIndex, bank: BankIdx): BakedSprite2x {
  const sp = planes.get(planeSpriteId(weaponId, pilot, bank));
  if (!sp) throw new Error(`missing ${planeSpriteId(weaponId, pilot, bank)}`);
  return sp;
}

function alphaMask(sp: BakedSprite2x): Uint8Array {
  const out = new Uint8Array(sp.width * sp.height);
  for (let i = 0; i < out.length; i++) out[i] = sp.rgba[i * 4 + 3]! > 0 ? 1 : 0;
  return out;
}

function alphaBytes(sp: BakedSprite2x): Uint8Array {
  const out = new Uint8Array(sp.width * sp.height);
  for (let i = 0; i < out.length; i++) out[i] = sp.rgba[i * 4 + 3]!;
  return out;
}

/** Centre-aligned (hitbox-on-hitbox) IoU of two binary masks of possibly different sizes. */
function alignedIoU(a: BakedSprite2x, b: BakedSprite2x): number {
  const ma = alphaMask(a);
  const mb = alphaMask(b);
  const W = Math.max(a.width, b.width);
  const H = Math.max(a.height, b.height);
  const oax = (W - a.width) / 2;
  const oay = (H - a.height) / 2;
  const obx = (W - b.width) / 2;
  const oby = (H - b.height) / 2;
  let inter = 0;
  let union = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ax = x - oax;
      const ay = y - oay;
      const bx = x - obx;
      const by = y - oby;
      const va = ax >= 0 && ay >= 0 && ax < a.width && ay < a.height ? ma[ay * a.width + ax]! : 0;
      const vb = bx >= 0 && by >= 0 && bx < b.width && by < b.height ? mb[by * b.width + bx]! : 0;
      if (va && vb) inter++;
      if (va || vb) union++;
    }
  }
  return union === 0 ? 0 : inter / union;
}

/** Opaque pixel counts left / right of the vertical centreline. */
function halfCounts(sp: BakedSprite2x): readonly [number, number] {
  const m = alphaMask(sp);
  const half = sp.width / 2;
  let l = 0;
  let r = 0;
  for (let y = 0; y < sp.height; y++) {
    for (let x = 0; x < sp.width; x++) {
      if (!m[y * sp.width + x]) continue;
      if (x < half) l++;
      else r++;
    }
  }
  return [l, r];
}

/** Opaque horizontal extent `[minX, maxX]` across all rows. */
function extentX(sp: BakedSprite2x): readonly [number, number] {
  const m = alphaMask(sp);
  let lo = sp.width;
  let hi = -1;
  for (let y = 0; y < sp.height; y++) {
    for (let x = 0; x < sp.width; x++) {
      if (!m[y * sp.width + x]) continue;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
  }
  return [lo, hi];
}

const FIVE_PATHS: readonly (readonly [string, ColorMatrix | null])[] = [
  ['raw', null],
  ...COLOR_BLIND_MODES.map((m) => [m, COLOR_BLIND_MATRICES[m]] as const),
  ['high_contrast', HIGH_CONTRAST_MATRIX] as const,
];

function forbiddenHits(list: Iterable<BakedSprite2x>): string[] {
  const out: string[] = [];
  for (const sp of list) {
    const seen = new Set<number>();
    for (let i = 0; i < sp.rgba.length; i += 4) {
      const a0 = sp.rgba[i + 3]!;
      if (a0 === 0) continue;
      const r0 = sp.rgba[i]!;
      const g0 = sp.rgba[i + 1]!;
      const b0 = sp.rgba[i + 2]!;
      const key = (r0 << 16) | (g0 << 8) | b0;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const [path, m] of FIVE_PATHS) {
        const [r, g, b] = m ? applyColorMatrix(m, r0, g0, b0, a0) : [r0, g0, b0];
        if (isInForbiddenBulletBand(r, g, b)) out.push(`${sp.id} #${key.toString(16).padStart(6, '0')} under ${path}`);
      }
    }
  }
  return out;
}

function shelfCursorY(frames: Iterable<Rectangle>): number {
  let cursorY = 0;
  for (const f of frames) cursorY = Math.max(cursorY, f.y + f.height + ATLAS_GUTTER_PX);
  return cursorY;
}

// ─────────────────────────────────────────────────────────────────────────────

describe('v07 Seat 1E — 50 weapon-bound plane sprites', () => {
  it('bakes exactly 50 plane_<shortKey>_p{1|2}_<bank> sprites on L3_AirUnits within 56×56', () => {
    expect(PLANE_SPRITE_IDS).toHaveLength(50);
    expect(new Set(PLANE_SPRITE_IDS).size).toBe(50);
    expect(planes.size).toBe(50);
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const shortKey = WEAPON_PLANES[weaponId].shortKey;
      const hull = PLANE_HULLS[weaponId];
      for (const pilot of PILOTS) {
        for (const bank of BANK_INDICES) {
          const id = `plane_${shortKey}_p${pilot + 1}_${BANK_SUFFIX[bank]}`;
          expect(planeSpriteId(weaponId, pilot, bank)).toBe(id);
          const sp = planes.get(planeSpriteId(weaponId, pilot, bank))!;
          expect(sp, id).toBeDefined();
          expect(sp.id).toBe(id);
          expect(sp.layer, id).toBe('L3_AirUnits');
          expect(sp.pixelScale, id).toBe(2);
          expect([sp.anchorX, sp.anchorY], id).toEqual([0.5, 0.5]);
          expect([sp.width, sp.height], id).toEqual([hull.size2x[0], hull.size2x[1]]);
          expect(sp.width, id).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
          expect(sp.height, id).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
          expect(sp.rgba.length).toBe(sp.width * sp.height * 4);
          // Opaque, crisp binary alpha (no AA fringes) and a substantial silhouette
          const a = alphaBytes(sp);
          let opaque = 0;
          for (const v of a) {
            expect(v === 0 || v === 255, `${id} binary alpha`).toBe(true);
            if (v) opaque++;
          }
          expect(opaque, `${id} non-empty`).toBeGreaterThan(sp.width * sp.height * 0.18);
          // Every silhouette sprite participates in Core Silhouette dedup
          expect(needsSilhouetteSprite(sp as AtlasBakedInput), id).toBe(true);
        }
      }
    }
  });

  it('b0 frames are exact left/right mirror-symmetric silhouettes', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      for (const pilot of PILOTS) {
        const sp = sprite(weaponId, pilot, 0);
        const m = alphaMask(sp);
        for (let y = 0; y < sp.height; y++) {
          for (let x = 0; x < sp.width; x++) {
            expect(m[y * sp.width + x], `${sp.id} (${x},${y})`).toBe(m[y * sp.width + (sp.width - 1 - x)]);
          }
        }
      }
    }
  });

  it('pixel-art ↔ PLANE_HULLS parity: b0 alpha mask == rasterizePlaneMask byte-for-byte', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const hullMask = rasterizePlaneMask(weaponId);
      const bankMask = planeBankMask(weaponId, 0);
      expect(Array.from(bankMask.data)).toEqual(Array.from(hullMask.data));
      for (const pilot of PILOTS) {
        const sp = sprite(weaponId, pilot, 0);
        expect([sp.width, sp.height]).toEqual([hullMask.w, hullMask.h]);
        expect(Array.from(alphaMask(sp)), sp.id).toEqual(Array.from(hullMask.data));
      }
      // Every banked frame's alpha equals its bank-projected hull raster
      for (const bank of BANK_INDICES) {
        const expected = planeBankMask(weaponId, bank).data;
        for (const pilot of PILOTS) {
          expect(Array.from(alphaMask(sprite(weaponId, pilot, bank))), planeSpriteId(weaponId, pilot, bank)).toEqual(
            Array.from(expected),
          );
        }
      }
    }
  });

  it('banking foreshortens the correct wing (BANK_TRANSFORMS) while staying close to the b0 hull', () => {
    expect(bankSideScale(-1, -2)).toBe(BANK_TRANSFORMS[-2].leftScale);
    expect(bankSideScale(1, 2)).toBe(BANK_TRANSFORMS[2].rightScale);
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const b0 = sprite(weaponId, 0, 0);
      const [b0Lo, b0Hi] = extentX(b0);
      const [l0, r0] = halfCounts(b0);
      expect(l0).toBe(r0);
      for (const bank of [-2, -1, 1, 2] as const) {
        const sp = sprite(weaponId, 0, bank);
        const [l, r] = halfCounts(sp);
        const [lo, hi] = extentX(sp);
        if (bank < 0) {
          expect(l, `${sp.id} left half shrinks`).toBeLessThan(r);
          expect(lo, `${sp.id} left tip pulls in`).toBeGreaterThan(b0Lo);
        } else {
          expect(r, `${sp.id} right half shrinks`).toBeLessThan(l);
          expect(hi, `${sp.id} right tip pulls in`).toBeLessThan(b0Hi);
        }
        expect(alignedIoU(sp, b0), `${sp.id} vs b0`).toBeGreaterThan(0.7);
      }
      // bm2 / bp2 are exact mirror images of each other's silhouette (symmetric transform table)
      const bm2 = alphaMask(sprite(weaponId, 0, -2));
      const bp2 = alphaMask(sprite(weaponId, 0, 2));
      const w = b0.width;
      for (let y = 0; y < b0.height; y++) {
        for (let x = 0; x < w; x++) expect(bm2[y * w + x]).toBe(bp2[y * w + (w - 1 - x)]);
      }
    }
  });

  it('P1 & P2 share byte-identical alpha masks (differing only in Crimson vs Amber livery) → 25 silhouette shapes', () => {
    for (const weaponId of WEAPON_PLANE_ORDER) {
      for (const bank of BANK_INDICES) {
        const p1 = sprite(weaponId, 0, bank);
        const p2 = sprite(weaponId, 1, bank);
        expect([p2.width, p2.height]).toEqual([p1.width, p1.height]);
        expect(Array.from(alphaBytes(p2)), `${p1.id} vs ${p2.id}`).toEqual(Array.from(alphaBytes(p1)));
        // Livery visibly differs (the hull body ramp is pilot-coloured)
        let diff = 0;
        let opaque = 0;
        for (let i = 0; i < p1.rgba.length; i += 4) {
          if (p1.rgba[i + 3] === 0) continue;
          opaque++;
          if (p1.rgba[i] !== p2.rgba[i] || p1.rgba[i + 1] !== p2.rgba[i + 1] || p1.rgba[i + 2] !== p2.rgba[i + 2]) diff++;
        }
        expect(diff / opaque, `${p1.id} livery diff ratio`).toBeGreaterThanOrEqual(0.5);
      }
    }
    // Real Core Silhouette dedup collapses the 50 planes onto exactly 25 unique shapes
    const sil = createSilhouetteAtlas(planes as ReadonlyMap<string, AtlasBakedInput>);
    try {
      expect(sil.spriteCount).toBe(50);
      expect(sil.uniqueShapeCount).toBe(25);
      for (const id of PLANE_SPRITE_IDS) {
        if (!id.includes('_p1_')) continue;
        const twin = id.replace('_p1_', '_p2_');
        expect(sil.get(twin)!.frame, `${id} shares a silhouette frame`).toEqual(sil.get(id)!.frame);
      }
    } finally {
      sil.destroy();
    }
  });

  it('pairwise centre-aligned b0 silhouette IoU ≤ 0.66 across all 10 plane pairs (hard gate < 0.70)', () => {
    const rows: string[] = [];
    let maxIoU = 0;
    let pairs = 0;
    for (let a = 0; a < WEAPON_PLANE_ORDER.length; a++) {
      for (let b = a + 1; b < WEAPON_PLANE_ORDER.length; b++) {
        const wa = WEAPON_PLANE_ORDER[a]!;
        const wb = WEAPON_PLANE_ORDER[b]!;
        const iou = alignedIoU(sprite(wa, 0, 0), sprite(wb, 0, 0));
        rows.push(`${wa} × ${wb}: ${iou.toFixed(3)}`);
        expect(iou, `${wa}×${wb}`).toBeLessThan(0.7);
        expect(iou, `${wa}×${wb}`).toBeLessThanOrEqual(0.66);
        maxIoU = Math.max(maxIoU, iou);
        pairs++;
      }
    }
    expect(pairs).toBe(10);
    console.info(`[weaponPlanesSprites] b0 aligned IoU (max ${maxIoU.toFixed(3)}):\n  ${rows.join('\n  ')}`);
  });

  it('obeys the 5-path Palette Law: 0 forbidden-band pixels on all 50 planes + 12 auxiliaries', () => {
    expect(forbiddenHits(planes.values())).toEqual([]);
    expect(forbiddenHits(aux.values())).toEqual([]);
    // Literal pure magenta never appears either
    for (const sp of [...planes.values(), ...aux.values()]) {
      for (let i = 0; i < sp.rgba.length; i += 4) {
        if (sp.rgba[i + 3] === 0) continue;
        expect(sp.rgba[i] === 255 && sp.rgba[i + 1] === 0 && sp.rgba[i + 2] === 255, sp.id).toBe(false);
      }
    }
  });

  it('passes the anti-flatness craft gate with Toaplan detail (≥ 4 tonal steps, ΔV ≥ 0.12, canopy gleam, emissive accents)', () => {
    for (const sp of planes.values()) {
      const colors = new Set<number>();
      const steps = new Set<number>();
      let minV = 1;
      let maxV = 0;
      let white = 0;
      for (let i = 0; i < sp.rgba.length; i += 4) {
        if (sp.rgba[i + 3] === 0) continue;
        const r = sp.rgba[i]!;
        const g = sp.rgba[i + 1]!;
        const b = sp.rgba[i + 2]!;
        colors.add((r << 16) | (g << 8) | b);
        const { v } = rgbToHsv(r, g, b);
        steps.add(Math.round(v * 20));
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
        if (r === 255 && g === 255 && b === 255) white++;
      }
      expect(steps.size, `${sp.id} tonal steps`).toBeGreaterThanOrEqual(4);
      expect(maxV - minV, `${sp.id} tonal delta`).toBeGreaterThanOrEqual(0.12);
      expect(colors.size, `${sp.id} palette richness`).toBeGreaterThanOrEqual(14);
      expect(white, `${sp.id} canopy / spinner gleam`).toBeGreaterThanOrEqual(1);
      expect(sp.emissiveRgba, `${sp.id} emissive accents`).toBeDefined();
      let lit = 0;
      for (let i = 3; i < sp.emissiveRgba!.length; i += 4) {
        if (sp.emissiveRgba![i]! > 0) {
          lit++;
          expect(sp.rgba[i], `${sp.id} emissive stays inside the hull`).toBe(255);
        }
      }
      expect(lit, `${sp.id} lit emissive px`).toBeGreaterThanOrEqual(2);
    }
  });

  it('is deterministic and honours includeNormals / onlyIds / excludeIds', () => {
    const again = bakeWeaponPlanes({ includeNormals: false });
    for (const [id, sp] of planes) expect(Array.from(again.get(id)!.rgba), id).toEqual(Array.from(sp.rgba));
    const withNormals = bakeWeaponPlanes({ onlyIds: new Set(['plane_flame_p1_b0']) });
    expect([...withNormals.keys()]).toEqual(['plane_flame_p1_b0']);
    const sp = withNormals.get('plane_flame_p1_b0')!;
    expect(sp.normalRgba).toBeDefined();
    expect(Array.from(sp.rgba)).toEqual(Array.from(planes.get('plane_flame_p1_b0')!.rgba));
    expect(planes.get('plane_flame_p1_b0')!.normalRgba).toBeUndefined();
    const excluded = bakeWeaponPlanes({ includeNormals: false, excludeIds: new Set(['plane_seeker_p2_bm1']) });
    expect(excluded.size).toBe(49);
    expect(excluded.has('plane_seeker_p2_bm1')).toBe(false);
    const combined = bakeWeaponPlaneSprites2x({ includeNormals: false });
    expect(combined.size).toBe(62);
  });
});

describe('v07 Seat 1E — absorbed airframes.ts auxiliaries & socket exports', () => {
  it('bakes all 12 retained auxiliaries byte-identical to the live Core bake', () => {
    expect(PLANE_AUX_SPRITE_IDS).toHaveLength(12);
    expect([...aux.keys()].sort()).toEqual([...PLANE_AUX_SPRITE_IDS].sort());
    const core = bakeCoreSprites({ includeNormals: false });
    for (const id of PLANE_AUX_SPRITE_IDS) {
      const mine = aux.get(id)!;
      const legacy = core.get(id as SpriteId)!;
      expect(legacy, `${id} in Core manifest`).toBeDefined();
      expect(
        [mine.width, mine.height, mine.pixelScale, mine.anchorX, mine.anchorY, mine.layer],
        id,
      ).toEqual([legacy.width, legacy.height, legacy.pixelScale, legacy.anchorX, legacy.anchorY, legacy.layer]);
      expect(mine.layer).toBe('L3_AirUnits');
      let opaque = 0;
      for (let i = 3; i < mine.rgba.length; i += 4) if (mine.rgba[i]! > 0) opaque++;
      expect(opaque, `${id} non-empty`).toBeGreaterThan(0);
      expect(Array.from(mine.rgba), `${id} rgba`).toEqual(Array.from(legacy.rgba));
      expect(mine.emissiveRgba ? Array.from(mine.emissiveRgba) : null, `${id} emissive`).toEqual(
        legacy.emissiveRgba ? Array.from(legacy.emissiveRgba) : null,
      );
    }
  });

  it('PLANE_PROPULSION & PLANE_WING_POD_SOCKETS are keyed by WeaponId and sourced from PLANE_HULLS', () => {
    const toLogical = (p: readonly [number, number]): readonly [number, number] => [
      p[0] / SCHEMATIC_UNITS_PER_LOGICAL_PX,
      p[1] / SCHEMATIC_UNITS_PER_LOGICAL_PX,
    ];
    expect(Object.keys(PLANE_PROPULSION).sort()).toEqual([...WEAPON_PLANE_ORDER].sort());
    expect(Object.keys(PLANE_WING_POD_SOCKETS).sort()).toEqual([...WEAPON_PLANE_ORDER].sort());
    for (const weaponId of WEAPON_PLANE_ORDER) {
      const hull = PLANE_HULLS[weaponId];
      expect(PLANE_PROPULSION[weaponId].kind).toBe(hull.propulsion.kind);
      expect(PLANE_PROPULSION[weaponId].offsets).toEqual(hull.propulsion.offsets.map(toLogical));
      expect(PLANE_PROPULSION[weaponId].offsets.length).toBeGreaterThan(0);
      expect(PLANE_WING_POD_SOCKETS[weaponId]).toEqual([toLogical(hull.wingPods[0]), toLogical(hull.wingPods[1])]);
      // Sockets & mounts sit on the painted hull (b0, pixel holding the socket on its own side)
      const sp = sprite(weaponId, 0, 0);
      const m = alphaMask(sp);
      const onHull = (lx: number, ly: number): boolean => {
        const x = Math.floor(sp.width / 2 + lx * 2 - (lx < 0 ? 1e-9 : 0));
        const y = Math.floor(sp.height / 2 + ly * 2);
        return m[y * sp.width + x] === 1;
      };
      for (const [x, y] of PLANE_PROPULSION[weaponId].offsets) expect(onHull(x, y), `${weaponId} propulsion ${x},${y}`).toBe(true);
      for (const [x, y] of PLANE_WING_POD_SOCKETS[weaponId]) expect(onHull(x, y), `${weaponId} pod ${x},${y}`).toBe(true);
      // Pod sockets are mirror pairs within the half wingspan
      const [l, r] = PLANE_WING_POD_SOCKETS[weaponId];
      expect(l[0]).toBe(-r[0]);
      expect(l[1]).toBe(r[1]);
      expect(Math.abs(r[0])).toBeLessThanOrEqual(hull.halfSpanPx);
    }
    // §2.1 plan-locked socket table
    expect(PLANE_PROPULSION.wpn_seeker).toEqual({ kind: 'jet', offsets: [[-1.5, 6], [1.5, 6]] });
    expect(PLANE_PROPULSION.wpn_spread).toEqual({ kind: 'jet', offsets: [[-3.5, 6], [3.5, 6]] });
    expect(PLANE_PROPULSION.wpn_flamer).toEqual({ kind: 'prop', offsets: [[0, -9]] });
    expect(PLANE_PROPULSION.wpn_beam).toEqual({ kind: 'jet', offsets: [[-2, 12], [2, 12]] });
    expect(PLANE_PROPULSION.wpn_flame).toEqual({ kind: 'prop', offsets: [[-6.5, -8], [6.5, -8]] });
    expect(PLANE_WING_POD_SOCKETS.wpn_seeker).toEqual([[-5, -0.5], [5, -0.5]]);
    expect(PLANE_WING_POD_SOCKETS.wpn_spread).toEqual([[-8.5, 1.5], [8.5, 1.5]]);
    expect(PLANE_WING_POD_SOCKETS.wpn_flamer).toEqual([[-6, 2], [6, 2]]);
    expect(PLANE_WING_POD_SOCKETS.wpn_beam).toEqual([[-5, 6.5], [5, 6.5]]);
    expect(PLANE_WING_POD_SOCKETS.wpn_flame).toEqual([[-9.5, 1], [9.5, 1]]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Simulated Core Atlas shelf packs (real hybrid atlas packer)
// ─────────────────────────────────────────────────────────────────────────────

interface PackReport {
  readonly albedoCursorY: number;
  readonly silhouetteCursorY: number;
  readonly uniqueShapes: number;
  readonly silhouetteSprites: number;
  readonly coreVramBytes: number;
}

function simulateCorePack(manifest: ReadonlyMap<string, AtlasBakedInput>): PackReport {
  const hybrid = createHybridSpriteAtlas(manifest, { includeNormals: false });
  try {
    const sources = hybrid.getCoreGpuSources();
    const albedo = sources.filter((s) => s.label.includes('albedo'));
    const silhouette = sources.filter((s) => s.label.includes('silhouette'));
    expect(albedo).toHaveLength(1);
    expect([albedo[0]!.width, albedo[0]!.height]).toEqual([CORE_ATLAS_PAGE_W, CORE_ATLAS_PAGE_H]);
    expect(silhouette).toHaveLength(1);
    expect([silhouette[0]!.width, silhouette[0]!.height]).toEqual([SILHOUETTE_PAGE_W, SILHOUETTE_PAGE_H]);
    expect(sources.filter((s) => s.label.includes('normal'))).toHaveLength(0);
    expect(sources.filter((s) => s.label.includes('emissive'))).toHaveLength(0);
    expect(hybrid.coreVramBytes).toBe(5 * 1024 * 1024);

    const ids = [...manifest.keys()] as SpriteId[];
    const albedoCursorY = shelfCursorY(ids.map((id) => hybrid.entry(id).texture.frame));
    const silFrames: Rectangle[] = [];
    for (const id of ids) {
      const tex = hybrid.silhouette(id);
      if (tex) silFrames.push(tex.frame);
    }
    for (const id of PLANE_SPRITE_IDS) expect(hybrid.silhouette(id as unknown as SpriteId), id).not.toBeNull();
    return {
      albedoCursorY,
      silhouetteCursorY: shelfCursorY(silFrames),
      uniqueShapes: hybrid.coreSilhouetteUniqueCount,
      silhouetteSprites: hybrid.coreSilhouetteSpriteCount,
      coreVramBytes: hybrid.coreVramBytes,
    };
  } finally {
    hybrid.destroy();
  }
}

describe('v07 Seat 1E — simulated Core Atlas shelf-pack proof (exact 5.00 MB Core)', () => {
  const core = bakeCoreSprites({ includeNormals: false });
  const runtimePlanes = bakeWeaponPlanes({ includeNormals: false });
  const runtimeAux = bakePlaneAuxiliaries({ includeNormals: false });

  it('Wave 3.1D coexistence (272 Core + 50 planes) fits 1 Albedo 1024² + 1 Silhouette 512²', () => {
    expect(CORE_SPRITE_IDS).toHaveLength(272);
    const manifest = new Map<string, AtlasBakedInput>(core as ReadonlyMap<string, AtlasBakedInput>);
    for (const [id, sp] of runtimePlanes) {
      expect(manifest.has(id), `${id} must be new`).toBe(false);
      manifest.set(id, sp);
    }
    expect(manifest.size).toBe(322);
    const r = simulateCorePack(manifest);
    // 48 HEAD shapes + 25 new plane shapes; 76 HEAD silhouette sprites + 50 planes
    expect(r.uniqueShapes).toBe(73);
    expect(r.silhouetteSprites).toBe(126);
    // Exact §3.2 Seat 4 probe numbers: Albedo 668/1024, Silhouette 378/512
    expect(r.albedoCursorY).toBe(668);
    expect(r.silhouetteCursorY).toBe(378);
    expect(r.albedoCursorY).toBeLessThanOrEqual(CORE_ATLAS_PAGE_H);
    expect(r.silhouetteCursorY).toBeLessThanOrEqual(SILHOUETTE_PAGE_H);
    console.info(
      `[weaponPlanesSprites] coexistence: albedo ${r.albedoCursorY}/1024, silhouette ${r.silhouetteCursorY}/512 (${r.uniqueShapes} shapes), core ${r.coreVramBytes} B`,
    );
  });

  it('Wave 3.3 contracted (−40 airframe_* −6 plane_p* −3 L7 +50 planes) fits with generous headroom', () => {
    const removed = (id: string): boolean =>
      id.startsWith('airframe_') ||
      /^plane_p[12]_/.test(id) ||
      id === 'hitbox_p1' ||
      id === 'hitbox_p2' ||
      id === 'graze_ring';
    const removedIds = [...core.keys()].filter(removed);
    expect(removedIds.filter((id) => id.startsWith('airframe_'))).toHaveLength(40);
    expect(removedIds.filter((id) => /^plane_p[12]_/.test(id))).toHaveLength(6);
    expect(removedIds.filter((id) => id === 'hitbox_p1' || id === 'hitbox_p2' || id === 'graze_ring')).toHaveLength(3);

    const manifest = new Map<string, AtlasBakedInput>();
    for (const [id, sp] of core) if (!removed(id)) manifest.set(id, sp);
    // Auxiliaries now sourced from weaponPlanes.ts (airframes.ts deleted)
    for (const [id, sp] of runtimeAux) {
      expect(manifest.has(id), `${id} retained in Core`).toBe(true);
      manifest.set(id, sp);
    }
    for (const [id, sp] of runtimePlanes) manifest.set(id, sp);
    expect(manifest.size).toBe(272 - 49 + 50);

    const r = simulateCorePack(manifest);
    // 28 retained unit shapes + 25 plane shapes
    expect(r.uniqueShapes).toBe(53);
    expect(r.silhouetteSprites).toBe(30 + 50);
    // Exact §3.2 final numbers: Albedo 576/1024 (448 px free), Silhouette 298/512 (214 px free)
    expect(r.albedoCursorY).toBe(576);
    expect(r.silhouetteCursorY).toBe(298);
    // Generous headroom: ≥ 25% of each page left free
    expect(r.albedoCursorY).toBeLessThanOrEqual(768);
    expect(r.silhouetteCursorY).toBeLessThanOrEqual(384);
    console.info(
      `[weaponPlanesSprites] contracted: albedo ${r.albedoCursorY}/1024, silhouette ${r.silhouetteCursorY}/512 (${r.uniqueShapes} shapes), core ${r.coreVramBytes} B`,
    );
  });
});
