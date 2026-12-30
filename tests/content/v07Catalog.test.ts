/**
 * Fire Sharker v0.9 — Catalog & contract verification (6 planes / 54 Overhauls / 72 builds / 18 Doctrine Kits).
 *
 * Covers the content/contract modules:
 *   - 6 weapon-bound aircraft (exact integers) + render hulls (size, span, `b0` mirror symmetry,
 *     pairwise aligned silhouette IoU ≤ 0.66, raw AABB IoU ≤ 0.70, muzzle/socket parity),
 *   - 54 Overhauls (bits 0..8, 12 reachable 5-pick end builds per plane = 72),
 *   - 23 System Modules (0 weapon DPS, compile-time safety literals, chassis eligibility),
 *   - Refit schedules / par builds, 18 Doctrine Kits, `v07SimTypes` code tables,
 *   - `derivePilotStats` / `clampPilotResourcesToStats` caps across all 6 planes × all stat-mutating subsets + flag modules.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { STRINGS_EN } from '@content/strings.en';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, isClassicSectorId, resolveSectorDef, type CampaignSectorId, type WeaponId, type WeaponLevel } from '@content/types';
import {
  DOCTRINE_KIT_ORDER,
  DOCTRINE_KITS,
  resolveKitAtPar,
  type DoctrineKitId,
} from '@content/doctrineKits';
import {
  ARCADE_PURE_BOSS_HP_BPS,
  CLASSIC_REFIT_PAUSES,
  CLASSIC_REFIT_SCHEDULE,
  CORE_MAX_REFIT_MODALS,
  CORE_REFIT_SCHEDULE,
  PAR_BUILD_BY_SECTOR,
  effectiveParModuleCount,
  refitScheduleFor,
} from '@content/draftSchedule';
import {
  PLANE_HULLS,
  PLANE_MAX_HALF_SPAN_PX,
  PLANE_MAX_SIZE_2X,
  SCHEMATIC_UNITS_PER_2X_PX,
  SCHEMATIC_UNITS_PER_LOGICAL_PX,
  hullContains,
  muzzleNoseDyPx,
  planeHullSvgPath,
  planeMaskSpans,
  rasterizePlaneMask,
  type PlaneMask,
} from '@content/planeHulls';
import {
  MAX_BOMBS_V4,
  MAX_CAPACITOR_BONUS_BPS,
  MAX_GRAZE_RADIUS_FX,
  MAX_MOVE_SPEED_FX,
  MAX_SHIELD_CHARGES_V4,
  MAX_ACTIVE_MODULES,
  MAX_SYSTEM_MODULES,
  MAX_TRACTOR_RADIUS_FX,
  MIN_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_TICKS_V4,
  MIN_SHATTER_LOCKOUT_TICKS,
  BASE_PICKUP_COLLECT_RADIUS_FX,
  BASE_SHATTER_LOCKOUT_TICKS,
  SYSTEM_MODULE_CATEGORIES,
  SYSTEM_MODULE_ORDER,
  SYSTEM_MODULE_PARAMS,
  SYSTEM_MODULES,
  SYS_FLAG,
  isActiveModule,
  isModuleEligibleForPlane,
  moduleMaskBit,
  moduleMaskOf,
  type SystemModuleId,
} from '@content/systemModules';
import {
  CODE_TO_DRAFT_ACTION,
  DRAFT_ACTION_CODE,
  DRAFT_ACTION_COUNT,
  FUSE_MODE,
  SHOT_BEHAVIOR,
  isDraftActionCode,
  type DraftAction,
  type PilotStatBlock,
  type V07PilotStatTables,
} from '@content/v07SimTypes';
import { WEAPON_PLANE_ORDER, WEAPON_PLANES, getWeaponPlane } from '@content/weaponPlanes';
import {
  MAX_OVERHAUL_PICKS,
  OVERHAUL_BOSS_BUDGET_BPS,
  WEAPON_FAMILIES_BY_WEAPON,
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  OVERHAUL_BOSS_BAND_MAX_BPS,
  OVERHAUL_BOSS_BAND_MIN_BPS,
  OVERHAUL_BOSS_TARGET_CEILING_BPS,
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  hasUpgradeBit,
  isLegalUpgradeMask,
  nextRankInFamily,
  nextUpgradeInFamily,
  upgradeBit,
  upgradeCount,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import {
  BPS_ONE,
  CAPACITOR_LOCKOUT_TICKS,
  MAX_CAPACITOR_BONUS_BPS as SIM_MAX_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_TICKS_V4 as SIM_MIN_CHARGE_RECHARGE_TICKS_V4,
  PLAYER_PICKUP_R_FX,
  SYS_FLAG as SIM_SYS_FLAG,
  SYSTEM_MODULE_PARAMS as SIM_SYSTEM_MODULE_PARAMS,
} from '@sim/constants';
import * as SimPilotStats from '@sim/state/pilotStats';
import {
  createDefaultPilotStatBlock,
  effectiveCapacitorRateBps,
  effectiveFocusSpeedFx,
  effectiveGrazeRadiusFx,
  effectiveMaxBombs,
  effectiveMaxShieldCharges,
  effectiveMinRechargeTicks,
  effectiveMoveSpeedFx,
  effectivePickupCollectRadiusFx,
  effectiveShatterLockoutTicks,
  effectiveTractorRadiusFx,
  hasSystemFlag,
  hasSystemModule,
  pilotHitboxRadiusFx,
} from '@sim/state/pilotStats';
import { clampPilotResourcesToStats, derivePilotStats } from '@sim/systems/pilotStatsMut';

const TABLES: V07PilotStatTables = { weaponPlanes: WEAPON_PLANES, systemModules: SYSTEM_MODULES };
const derive = (out: PilotStatBlock, id: WeaponId, mask: number): PilotStatBlock => derivePilotStats(out, id, mask, TABLES);
const defaults = (id: WeaponId): PilotStatBlock => createDefaultPilotStatBlock(id, TABLES);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/* ------------------------------------------------------------------ */
/* §2.1 Five weapon-bound aircraft                                     */
/* ------------------------------------------------------------------ */

const EXPECTED_PLANES: Record<WeaponId, Record<string, number | string>> = {
  wpn_seeker: {
    shortKey: 'seeker',
    logicalW: 16,
    logicalH: 16,
    halfSpanPx: 8,
    noseOffsetFx: 1_536,
    hitboxRadiusFx: 384,
    moveSpeedFx: 704,
    focusSpeedFx: 352,
    grazeRadiusFx: 5_120,
    startBombs: 0,
    maxBombs: 0,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'no_bomb_bay',
    displayName: 'VX-5 Volt Wasp',
  },
  wpn_beam: {
    shortKey: 'beam',
    logicalW: 16,
    logicalH: 28,
    halfSpanPx: 8,
    noseOffsetFx: 3_328,
    hitboxRadiusFx: 448,
    moveSpeedFx: 736, // balance-v5: 672 -> 736
    focusSpeedFx: 368,
    grazeRadiusFx: 4_096,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 2_500,
    lives: 3,
    chassisRule: 'overclocked_capacitor',
    displayName: 'PL-7 Prism Lancer',
  },
  wpn_spread: {
    shortKey: 'spread',
    logicalW: 26,
    logicalH: 16,
    halfSpanPx: 13,
    noseOffsetFx: 1_280,
    hitboxRadiusFx: 448,
    moveSpeedFx: 784,
    focusSpeedFx: 392,
    grazeRadiusFx: 4_096,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'close_air_support',
    displayName: 'FS-2 Cyan Shrike',
  },
  wpn_flamer: {
    shortKey: 'flamer',
    logicalW: 20,
    logicalH: 22,
    halfSpanPx: 10,
    noseOffsetFx: 2_048,
    hitboxRadiusFx: 512,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    grazeRadiusFx: 4_096,
    startBombs: 2,
    maxBombs: 3,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'heavy_ordnance_bay',
    displayName: 'MK-I Fire Shark',
  },
  wpn_flame: {
    shortKey: 'flame',
    logicalW: 28,
    logicalH: 26,
    halfSpanPx: 14,
    noseOffsetFx: 2_560,
    hitboxRadiusFx: 576,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    grazeRadiusFx: 4_608,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 2,
    startShieldCharges: 2,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'dual_aegis_hull',
    displayName: 'HG-9 Iron Bastion',
  },
  wpn_chakram: {
    shortKey: 'chakram',
    logicalW: 28,
    logicalH: 11,
    halfSpanPx: 14,
    noseOffsetFx: 1_024,
    hitboxRadiusFx: 448,
    moveSpeedFx: 752,
    focusSpeedFx: 376,
    grazeRadiusFx: 4_608,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 1,
    startShieldCharges: 1,
    capacitorRateBonusBps: 0,
    lives: 3,
    chassisRule: 'kinetic_catch',
    displayName: 'KX-6 Cobalt Glaive',
  },
};

const ALL_WEAPONS = Object.keys(EXPECTED_PLANES) as WeaponId[];

describe('v0.7 Catalog — §2.1 weapon-bound aircraft', () => {
  it('keys exactly 6 planes 1:1 by WeaponId in canonical Flight Deck order', () => {
    expect(WEAPON_PLANE_ORDER).toEqual(['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame', 'wpn_chakram']);
    expect(Object.keys(WEAPON_PLANES).sort()).toEqual([...ALL_WEAPONS].sort());
    expect(Object.keys(CONTENT_REGISTRY.weapons).sort()).toEqual([...ALL_WEAPONS].sort());
    for (const id of ALL_WEAPONS) {
      expect(WEAPON_PLANES[id].weaponId).toBe(id);
      expect(getWeaponPlane(id)).toBe(WEAPON_PLANES[id]);
    }
  });

  it.each(ALL_WEAPONS)('%s matches every exact §2.1 integer field', (id) => {
    const plane = WEAPON_PLANES[id] as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(EXPECTED_PLANES[id])) expect(plane[k], `${id}.${k}`).toBe(v);
  });

  it.each(ALL_WEAPONS)('%s keeps lives 3, exact 50%% Precision Dodge and canonical UI metadata', (id) => {
    const p = WEAPON_PLANES[id];
    expect(p.lives).toBe(3);
    expect(p.moveSpeedFx & 1).toBe(0);
    expect(p.focusSpeedFx).toBe(p.moveSpeedFx >> 1);
    expect(p.noseOffsetFx & 255).toBe(0);
    expect(p.halfSpanPx * 2).toBe(p.logicalW);
    expect(p.hitboxRadiusFx).toBeGreaterThanOrEqual(384);
    expect(p.hitboxRadiusFx).toBeLessThanOrEqual(576);
    expect(p.startBombs).toBeLessThanOrEqual(p.maxBombs);
    expect(p.startShieldCharges).toBe(p.maxShieldCharges);
    expect(p.displayName).toBe(`${p.code} ${p.callsign}`);
    expect(p.pillarLabel.length).toBeGreaterThan(0);
    expect(p.ruleTitle.length).toBeGreaterThan(0);
    expect(p.ruleSummary.length).toBeGreaterThan(0);
  });

  it('only Fire Shark is a 3-bomb chassis, only Bulwark a 2-shield chassis, Wasp carries no bombs', () => {
    expect(ALL_WEAPONS.filter((id) => WEAPON_PLANES[id].maxBombs === 3)).toEqual(['wpn_flamer']);
    expect(ALL_WEAPONS.filter((id) => WEAPON_PLANES[id].maxShieldCharges === 2)).toEqual(['wpn_flame']);
    expect(ALL_WEAPONS.filter((id) => WEAPON_PLANES[id].maxBombs === 0)).toEqual(['wpn_seeker']);
  });

  it('N18-2: pins hullHalfWFx / hullNoseFx / hullTailFx parity against compiled sprite alpha bounds for all 6 planes', () => {
    const decodeRgbaPng = (buf: Buffer): { w: number; h: number; data: Uint8Array } => {
      let off = 8;
      let w = 0;
      let h = 0;
      let colorType = 0;
      const idat: Buffer[] = [];
      while (off < buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        const chunk = buf.subarray(off + 8, off + 8 + len);
        if (type === 'IHDR') {
          w = chunk.readUInt32BE(0);
          h = chunk.readUInt32BE(4);
          colorType = chunk[9]!;
        } else if (type === 'IDAT') {
          idat.push(chunk);
        } else if (type === 'IEND') {
          break;
        }
        off += 12 + len;
      }
      expect(colorType, 'plane pack PNG must be RGBA (colorType 6)').toBe(6);
      const raw = inflateSync(Buffer.concat(idat));
      const bpp = 4;
      const stride = w * bpp;
      const out = new Uint8Array(w * h * bpp);
      for (let y = 0; y < h; y++) {
        const filter = raw[y * (stride + 1)]!;
        const rowIn = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const rowOff = y * stride;
        const prevOff = (y - 1) * stride;
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? out[rowOff + i - bpp]! : 0;
          const b = y > 0 ? out[prevOff + i]! : 0;
          const c = y > 0 && i >= bpp ? out[prevOff + i - bpp]! : 0;
          let v = rowIn[i]!;
          if (filter === 1) v = (v + a) & 0xff;
          else if (filter === 2) v = (v + b) & 0xff;
          else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
          else if (filter === 4) {
            const p = a + b - c;
            const pa = Math.abs(p - a);
            const pb = Math.abs(p - b);
            const pc = Math.abs(p - c);
            const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            v = (v + pr) & 0xff;
          }
          out[rowOff + i] = v;
        }
      }
      return { w, h, data: out };
    };

    type ManifestSprite = { x: number; y: number; w: number; h: number; anchorX: number; anchorY: number; replaces?: string };
    const measured = new Map<string, { frames: number; maxHalfW: number; maxNose: number; maxTail: number }>();

    for (const pack of ['v7-planes-jets', 'v7-planes-props'] as const) {
      const packDir = path.join(ROOT, 'assets', 'sprites', pack);
      const manifest = JSON.parse(readFileSync(path.join(packDir, 'manifest.json'), 'utf8')) as { sprites: ManifestSprite[] };
      const png = decodeRgbaPng(readFileSync(path.join(packDir, 'sheet.png')));
      for (const s of manifest.sprites) {
        if (!s.replaces || !s.replaces.startsWith('plane_')) continue;
        const shortKey = s.replaces.split('_')[1]!;
        let minX = s.w;
        let maxX = -1;
        let minY = s.h;
        let maxY = -1;
        for (let dy = 0; dy < s.h; dy++) {
          for (let dx = 0; dx < s.w; dx++) {
            const alpha = png.data[((s.y + dy) * png.w + (s.x + dx)) * 4 + 3]!;
            if (alpha > 0) {
              if (dx < minX) minX = dx;
              if (dx > maxX) maxX = dx;
              if (dy < minY) minY = dy;
              if (dy > maxY) maxY = dy;
            }
          }
        }
        const halfW = Math.max(s.anchorX - minX, maxX - s.anchorX + 1);
        const nose = s.anchorY - minY;
        const tail = maxY - s.anchorY + 1;
        const prev = measured.get(shortKey) ?? { frames: 0, maxHalfW: 0, maxNose: 0, maxTail: 0 };
        measured.set(shortKey, {
          frames: prev.frames + 1,
          maxHalfW: Math.max(prev.maxHalfW, halfW),
          maxNose: Math.max(prev.maxNose, nose),
          maxTail: Math.max(prev.maxTail, tail),
        });
      }
    }

    for (const id of WEAPON_PLANE_ORDER) {
      const plane = WEAPON_PLANES[id];
      const bounds = measured.get(plane.shortKey);
      expect(bounds, `${id} compiled sprite bounds`).toBeDefined();
      expect(bounds!.frames, `${id} 2 pilots × 5 bank frames`).toBe(10);
      expect(plane.hullHalfWFx, `${id}.hullHalfWFx`).toBe(bounds!.maxHalfW * 256);
      expect(plane.hullNoseFx, `${id}.hullNoseFx`).toBe(bounds!.maxNose * 256);
      expect(plane.hullTailFx, `${id}.hullTailFx`).toBe(bounds!.maxTail * 256);
    }
  });
});

/* ------------------------------------------------------------------ */
/* §2.1 Render hulls (planeHulls.ts)                                   */
/* ------------------------------------------------------------------ */

function maskAt(m: PlaneMask, i: number, j: number): boolean {
  return i >= 0 && i < m.w && j >= 0 && j < m.h && m.data[j * m.w + i] === 1;
}

// Translate the two centred masks into A's coordinates. Only the overlapping rectangle can
// contribute to intersection. The total opaque area of each mask is translation invariant.
function silhouetteIoU(a: PlaneMask, b: PlaneMask, dx: number, dy: number, totalArea: number): number {
  const left = (a.w >> 1) - (b.w >> 1) + dx;
  const top = (a.h >> 1) - (b.h >> 1) + dy;
  const x0 = Math.max(0, left);
  const x1 = Math.min(a.w, left + b.w);
  const y1 = Math.min(a.h, top + b.h);
  let inter = 0;
  for (let y = Math.max(0, top); y < y1; y++) {
    const ai = y * a.w;
    const bi = (y - top) * b.w - left;
    for (let x = x0; x < x1; x++) inter += a.data[ai + x]! & b.data[bi + x]!;
  }
  return inter / (totalArea - inter);
}

/** Best (worst-case) silhouette IoU over all integer translations within ±12 2× px. */
function bestShiftIoU(a: PlaneMask, b: PlaneMask): { aligned: number; best: number } {
  const area = a.data.reduce((sum, bit) => sum + bit, 0) + b.data.reduce((sum, bit) => sum + bit, 0);
  let best = 0;
  for (let dy = -12; dy <= 12; dy++) {
    for (let dx = -12; dx <= 12; dx++) best = Math.max(best, silhouetteIoU(a, b, dx, dy, area));
  }
  return { aligned: silhouetteIoU(a, b, 0, 0, area), best };
}

/** Raw AABB IoU of centred logical sprite rectangles. */
function aabbIoU(a: WeaponId, b: WeaponId): number {
  const pa = WEAPON_PLANES[a];
  const pb = WEAPON_PLANES[b];
  const inter = Math.min(pa.logicalW, pb.logicalW) * Math.min(pa.logicalH, pb.logicalH);
  return inter / (pa.logicalW * pa.logicalH + pb.logicalW * pb.logicalH - inter);
}

describe('v0.7 Catalog — §2.1 plane hulls (unhashed render SSoT)', () => {
  const masks = new Map<WeaponId, PlaneMask>(ALL_WEAPONS.map((id) => [id, rasterizePlaneMask(id)]));

  it('uses 2 schematic units per 2× px (4 per logical px)', () => {
    expect(SCHEMATIC_UNITS_PER_2X_PX).toBe(2);
    expect(SCHEMATIC_UNITS_PER_LOGICAL_PX).toBe(4);
    expect(Object.keys(PLANE_HULLS).sort()).toEqual([...ALL_WEAPONS].sort());
  });

  // v0.7 §2.1 procedural hull caps (56 2× px / 14 px half span); v0.8 plane art ships via pack `replaces`.
  it.each(ALL_WEAPONS)('%s: size2x ≤ [56, 56], halfSpanPx ≤ 14, parity with weaponPlanes', (id) => {
    const hull = PLANE_HULLS[id];
    const plane = WEAPON_PLANES[id];
    expect(hull.weaponId).toBe(id);
    expect(hull.shortKey).toBe(plane.shortKey);
    expect(hull.size2x).toEqual([plane.logicalW * 2, plane.logicalH * 2]);
    expect(hull.size2x[0]).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
    expect(hull.size2x[1]).toBeLessThanOrEqual(PLANE_MAX_SIZE_2X);
    expect(hull.halfSpanPx).toBe(plane.halfSpanPx);
    expect(hull.halfSpanPx).toBeLessThanOrEqual(PLANE_MAX_HALF_SPAN_PX);
    expect([PLANE_MAX_SIZE_2X, PLANE_MAX_HALF_SPAN_PX]).toEqual([56, 14]);
  });

  it.each(ALL_WEAPONS)('%s: integer right-half parts fit the sprite box and the span reaches halfSpanPx exactly', (id) => {
    const hull = PLANE_HULLS[id];
    const halfWU = hull.halfSpanPx * SCHEMATIC_UNITS_PER_LOGICAL_PX;
    const halfHU = hull.size2x[1];
    for (const part of hull.parts) {
      expect(part.length).toBeGreaterThanOrEqual(3);
      for (const [x, y] of part) {
        expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(halfWU);
        expect(Math.abs(y)).toBeLessThanOrEqual(halfHU);
      }
    }
    const m = masks.get(id) as PlaneMask;
    let leftCol = false;
    let rightCol = false;
    for (let j = 0; j < m.h; j++) {
      leftCol ||= maskAt(m, 0, j);
      rightCol ||= maskAt(m, m.w - 1, j);
    }
    expect(leftCol && rightCol).toBe(true);
  });

  it.each(ALL_WEAPONS)('%s: exact b0 left/right mirror symmetry', (id) => {
    const m = masks.get(id) as PlaneMask;
    let filled = 0;
    for (let j = 0; j < m.h; j++) {
      for (let i = 0; i < m.w; i++) {
        expect(m.data[j * m.w + i], `${id} (${i},${j})`).toBe(m.data[j * m.w + (m.w - 1 - i)]);
        filled += m.data[j * m.w + i] as number;
      }
    }
    expect(filled).toBeGreaterThan((m.w * m.h) >> 2);
  });

  it.each(ALL_WEAPONS)('%s: muzzleNoseDyPx = noseOffsetFx >> 8, sockets sit on the hull', (id) => {
    const hull = PLANE_HULLS[id];
    const plane = WEAPON_PLANES[id];
    expect(muzzleNoseDyPx(id)).toBe(plane.noseOffsetFx >> 8);
    expect(muzzleNoseDyPx(id) * 256).toBe(plane.noseOffsetFx);
    expect(hull.muzzle).toEqual([0, -muzzleNoseDyPx(id) * SCHEMATIC_UNITS_PER_LOGICAL_PX]);
    expect(hullContains(hull, hull.muzzle[0], hull.muzzle[1])).toBe(true);
    expect(hullContains(hull, 0, 0)).toBe(true);
    const [l, r] = hull.wingPods;
    expect(l).toEqual([-r[0], r[1]]);
    expect(hullContains(hull, l[0], l[1]) && hullContains(hull, r[0], r[1])).toBe(true);
    for (const [x, y] of hull.propulsion.offsets) expect(hullContains(hull, x, y), `${id} propulsion`).toBe(true);
    for (const [x, y] of hull.canopy) expect(hullContains(hull, x === 0 ? 1 : x, y), `${id} canopy`).toBe(true);
  });

  it('matches the §2.1 propulsion & wing-pod sockets (logical px × 4)', () => {
    const sockets: Record<WeaponId, { kind: string; prop: number[][]; pods: number[][] }> = {
      wpn_seeker: { kind: 'jet', prop: [[-6, 24], [6, 24]], pods: [[-20, -2], [20, -2]] },
      wpn_spread: { kind: 'jet', prop: [[-14, 24], [14, 24]], pods: [[-34, 6], [34, 6]] },
      wpn_flamer: { kind: 'prop', prop: [[0, -36]], pods: [[-24, 8], [24, 8]] },
      wpn_beam: { kind: 'jet', prop: [[-8, 48], [8, 48]], pods: [[-20, 26], [20, 26]] },
      wpn_flame: { kind: 'prop', prop: [[-26, -32], [26, -32]], pods: [[-38, 4], [38, 4]] },
      wpn_chakram: { kind: 'jet', prop: [[-18, 18], [18, 18]], pods: [[-36, -6], [36, -6]] },
    };
    for (const id of ALL_WEAPONS) {
      const hull = PLANE_HULLS[id];
      expect(hull.propulsion.kind).toBe(sockets[id].kind);
      expect(hull.propulsion.offsets).toEqual(sockets[id].prop);
      expect(hull.wingPods).toEqual(sockets[id].pods);
    }
  });

  it('pairwise aligned silhouette IoU ≤ 0.66 (also under worst-case translation) and raw AABB IoU ≤ 0.70', () => {
    const rows: string[] = [];
    let maxAligned = 0;
    let maxBest = 0;
    let maxAabb = 0;
    for (let i = 0; i < WEAPON_PLANE_ORDER.length; i++) {
      for (let j = i + 1; j < WEAPON_PLANE_ORDER.length; j++) {
        const a = WEAPON_PLANE_ORDER[i] as WeaponId;
        const b = WEAPON_PLANE_ORDER[j] as WeaponId;
        const { aligned, best } = bestShiftIoU(masks.get(a)!, masks.get(b)!);
        const aabb = aabbIoU(a, b);
        rows.push(`${a.padEnd(11)} × ${b.padEnd(11)} aligned=${aligned.toFixed(3)} bestShift=${best.toFixed(3)} aabb=${aabb.toFixed(3)}`);
        expect(aligned, `${a}×${b} aligned`).toBeLessThanOrEqual(0.66);
        expect(best, `${a}×${b} best-shift`).toBeLessThanOrEqual(0.66);
        expect(aabb, `${a}×${b} aabb`).toBeLessThanOrEqual(0.7);
        maxAligned = Math.max(maxAligned, aligned);
        maxBest = Math.max(maxBest, best);
        maxAabb = Math.max(maxAabb, aabb);
      }
    }
    expect(rows).toHaveLength(15);
    if (process.env.TEST_TELEMETRY === '1') {
      console.log(
        `[v07Catalog] plane IoU table (max aligned ${maxAligned.toFixed(3)}, best-shift ${maxBest.toFixed(3)}, aabb ${maxAabb.toFixed(3)}):\n  ${rows.join('\n  ')}`,
      );
    }
  });

  it('exports scanline spans and an SVG path consistent with the 2× mask', () => {
    for (const id of ALL_WEAPONS) {
      const m = masks.get(id) as PlaneMask;
      let fromSpans = 0;
      for (const [row, x0, x1] of planeMaskSpans(id)) {
        for (let x = x0; x < x1; x++) expect(maskAt(m, x, row)).toBe(true);
        fromSpans += x1 - x0;
      }
      expect(fromSpans).toBe(m.data.reduce((s, v) => s + v, 0));
      const d = planeHullSvgPath(id);
      expect(d.startsWith('M')).toBe(true);
      expect((d.match(/Z/g) ?? []).length).toBe(PLANE_HULLS[id].parts.length * 2);
    }
  });

});

/* ------------------------------------------------------------------ */
/* §2.2 Overhauls                                                      */
/* ------------------------------------------------------------------ */

/** Refit v2 Overhaul family keys in grammar order: 0 Focus, 1 Flight, 2 Role (docs/plans/refit-v2.md §6). */
const OVERHAUL_FAMILY_KEYS: Record<WeaponId, readonly [string, string, string]> = {
  wpn_spread: ['buckshot', 'slipstream', 'flak'],
  wpn_flame: ['lance', 'napalm', 'backdraft'],
  wpn_beam: ['rail', 'refr', 'arc'],
  wpn_seeker: ['vector', 'whip', 'escort'],
  wpn_flamer: ['dragon', 'hydra', 'nova'],
  wpn_chakram: ['sawlance', 'slingshot', 'aegis'],
};
const FAMILY_KINDS = ['focus', 'flight', 'role'] as const;

/**
 * Declared boss ΔDPS (bps) by weapon as `[floor, peak]` pairs, ordered by bit 0..8 (Overhauls v3, D-076). One row per
 * weapon: each W8b weapon seat edits only its own row. Floor = condition unmet, peak = condition fully met.
 */
const EXPECTED_BOSS_DELTAS: Record<WeaponId, readonly (readonly [floor: number, peak: number])[]> = {
  wpn_spread: [[500, 1_500], [500, 1_000], [500, 2_400], [500, 500], [500, 500], [1_000, 1_300], [500, 500], [500, 500], [1_000, 1_000]],
  wpn_flame: [[500, 500], [500, 1_300], [500, 2_800], [500, 500], [500, 500], [500, 3_000], [500, 500], [500, 500], [1_000, 1_300]],
  wpn_beam: [[700, 1_000], [500, 1_000], [450, 2_700], [500, 800], [500, 500], [450, 650], [500, 500], [500, 800], [450, 450]],
  wpn_seeker: [[500, 1_500], [500, 1_000], [500, 2_200], [500, 500], [500, 500], [500, 2_000], [500, 500], [500, 500], [500, 500]],
  wpn_flamer: [[500, 900], [500, 600], [500, 3_300], [500, 500], [500, 500], [1_000, 1_200], [500, 500], [500, 500], [500, 3_400]],
  wpn_chakram: [[500, 1_200], [500, 900], [500, 1_600], [500, 500], [500, 800], [500, 1_700], [500, 500], [500, 500], [500, 500]],
};

/** Ceiling (bps) on each weapon's build boss target (`<W>_BOSS_TARGET_CEILING_BPS`). One row per weapon. */
const EXPECTED_BOSS_TARGET_CEILING: Record<WeaponId, number> = {
  wpn_spread: 15_900,
  wpn_flame: 15_800,
  wpn_beam: 16_000,
  wpn_seeker: 16_000,
  wpn_flamer: 16_000,
  wpn_chakram: 16_000,
};

/** Simulate deterministic Refit offers (next rank of every unexhausted family) and collect end masks. */
function reachableEndBuilds(weaponId: WeaponId, picks: number): Set<number> {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let f = 0; f < 3; f++) {
      const card = nextUpgradeInFamily(weaponId, f, mask);
      if (card === null) continue;
      if (card.isCapstone && capstoneCount(mask) >= 1) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, picks);
  return out;
}

it('describes Mirror Walls boss scaling, the plane trail, Capacitor and Flamer stream counts', () => {
  const mirror = WEAPON_UPGRADES.wu_beam_refr_3;
  for (const bps of [mirror.bossFloorDeltaBps, mirror.bossPeakDeltaBps]) expect(mirror.summary).toContain(`+${bps / 100}%`);
  expect(WEAPON_UPGRADES.wu_flamer_hydra_2.summary).toContain('plane leaves a 1.5 s trail');
  expect(STRINGS_EN.weapons.wpn_seeker.desc).toContain('Score & Capacitor');
  expect(STRINGS_EN.weapons.wpn_flamer.desc).toContain('3–6 streams');
});

describe('v0.7 Catalog — §2.2 Weapon Overhauls', () => {
  const ids = Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[];

  it('defines exactly 54 cards (6 weapons × 3 families × 3 ranks) on bits 0..8', () => {
    expect(ids).toHaveLength(54);
    expect(new Set(ids).size).toBe(54);
    for (const weaponId of ALL_WEAPONS) {
      const list = WEAPON_UPGRADES_BY_WEAPON[weaponId];
      expect(list).toHaveLength(9);
      list.forEach((id, bit) => {
        const def = WEAPON_UPGRADES[id];
        expect(def.id).toBe(id);
        expect(def.weaponId).toBe(weaponId);
        expect(def.bit).toBe(bit);
        expect(def.bit).toBe(upgradeBit(def.familyIndex, def.rank));
        expect(def.familyIndex).toBe(Math.floor(bit / 3));
        expect(def.rank).toBe((bit % 3) + 1);
        expect(def.isCapstone).toBe(def.rank === 3);
        expect(def.familyId).toBe(`${WEAPON_PLANES[weaponId].shortKey}_${OVERHAUL_FAMILY_KEYS[weaponId][def.familyIndex]}`);
        expect(id).toBe(`wu_${def.familyId}_${def.rank}`);
        expect([def.bossFloorDeltaBps, def.bossPeakDeltaBps], `${id} [floor, peak]`).toEqual(EXPECTED_BOSS_DELTAS[weaponId][bit]);
        expect(def.bossTargetCeilingBps, `${id} ceiling`).toBe(EXPECTED_BOSS_TARGET_CEILING[weaponId]);
        expect(def.title.length && def.subtitle.length && def.summary.length).toBeGreaterThan(0);
      });
      const fams = WEAPON_FAMILIES_BY_WEAPON[weaponId];
      expect(fams).toHaveLength(3);
      fams.forEach((fam, fi) => {
        expect(fam.familyIndex).toBe(fi);
        expect(fam.kind).toBe(FAMILY_KINDS[fi]);
        expect(fam.weaponId).toBe(weaponId);
        expect(fam.cards).toEqual(list.slice(fi * 3, fi * 3 + 3));
      });
    }
  });

  it('every tuning param is an integer (or boolean) — zero floats', () => {
    for (const id of ids) {
      for (const [k, v] of Object.entries(WEAPON_UPGRADES[id].params)) {
        if (typeof v === 'boolean') continue;
        expect(Number.isInteger(v), `${id}.params.${k}`).toBe(true);
      }
      expect(Number.isInteger(WEAPON_UPGRADES[id].bossFloorDeltaBps)).toBe(true);
      expect(Number.isInteger(WEAPON_UPGRADES[id].bossPeakDeltaBps)).toBe(true);
      expect(Number.isInteger(WEAPON_UPGRADES[id].bossTargetCeilingBps)).toBe(true);
    }
    // Breach Cannon stores its banked focused-volley counter in bits 8..10 of overhaulRegs[0] (3 bits -> max everyNth 8).
    const breachEveryNth = WEAPON_UPGRADES.wu_spread_buckshot_3.params.everyNth ?? 8;
    expect(breachEveryNth).toBeGreaterThanOrEqual(1);
    expect(breachEveryNth).toBeLessThanOrEqual(8);
  });

  it('upgradeBit / hasUpgradeBit / nextRankInFamily walk ranks I → II → III then exhaust', () => {
    expect(upgradeBit(0, 1)).toBe(0);
    expect(upgradeBit(2, 3)).toBe(8);
    expect(hasUpgradeBit(0b100, 2)).toBe(true);
    expect(hasUpgradeBit(0b100, 1)).toBe(false);
    for (const weaponId of ALL_WEAPONS) {
      for (let f = 0; f < 3; f++) {
        let mask = 0;
        for (const rank of [1, 2, 3] as const) {
          expect(nextRankInFamily(weaponId, f, mask)).toBe(rank);
          mask |= 1 << upgradeBit(f, rank);
        }
        expect(nextRankInFamily(weaponId, f, mask)).toBeNull();
        expect(nextUpgradeInFamily(weaponId, f, mask)).toBeNull();
      }
      expect(nextRankInFamily(weaponId, 3, 0)).toBeNull();
    }
  });

  it('D-077: no card lowers boss damage below the plain weapon (every floor delta ≥ 0, peak ≥ floor)', () => {
    for (const id of ids) {
      const def = WEAPON_UPGRADES[id];
      expect(def.bossFloorDeltaBps, `${id} floor`).toBeGreaterThanOrEqual(0);
      expect(def.bossPeakDeltaBps, `${id} peak`).toBeGreaterThanOrEqual(def.bossFloorDeltaBps);
    }
  });

  it('reaches exactly 12 distinct legal 5-pick end builds per plane (72 total), each ≤ 1 Capstone', () => {
    let total = 0;
    for (const weaponId of ALL_WEAPONS) {
      const builds = reachableEndBuilds(weaponId, MAX_OVERHAUL_PICKS);
      expect(builds.size, weaponId).toBe(12);
      for (const mask of builds) {
        expect(isLegalUpgradeMask(mask)).toBe(true);
        expect(upgradeCount(mask)).toBe(5);
        expect(capstoneCount(mask)).toBeLessThanOrEqual(1);
        // D-077: both declared states of every end build sit inside the [1.00×, 1.60×] band.
        for (const declared of [declaredBossFloorDeltaBps(weaponId, mask), declaredBossPeakDeltaBps(weaponId, mask)]) {
          expect(BPS_ONE + declared, `${weaponId} 0b${mask.toString(2)}`).toBeGreaterThanOrEqual(OVERHAUL_BOSS_BAND_MIN_BPS);
          expect(BPS_ONE + declared, `${weaponId} 0b${mask.toString(2)}`).toBeLessThanOrEqual(OVERHAUL_BOSS_BAND_MAX_BPS);
        }
      }
      total += builds.size;
    }
    expect(total).toBe(72);
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(17_500);
    expect([OVERHAUL_BOSS_BAND_MIN_BPS, OVERHAUL_BOSS_BAND_MAX_BPS]).toEqual([10_000, 16_000]);
    // Each weapon's target ceiling stays inside the band and is shared by all 9 of its cards.
    for (const weaponId of ALL_WEAPONS) {
      expect(OVERHAUL_BOSS_TARGET_CEILING_BPS[weaponId], weaponId).toBeGreaterThanOrEqual(BPS_ONE);
      expect(OVERHAUL_BOSS_TARGET_CEILING_BPS[weaponId], weaponId).toBeLessThanOrEqual(OVERHAUL_BOSS_BAND_MAX_BPS);
    }
  });

  it('isLegalUpgradeMask rejects rank gaps, >5 picks, 2 Capstones and out-of-range bits', () => {
    expect(isLegalUpgradeMask(0)).toBe(true);
    expect(isLegalUpgradeMask(0b010)).toBe(false);
    expect(isLegalUpgradeMask(0b111_111)).toBe(false);
    expect(isLegalUpgradeMask(0b011_011_011)).toBe(false);
    expect(isLegalUpgradeMask(1 << 9)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* §2.3 System Modules                                                 */
/* ------------------------------------------------------------------ */

const MODULE_ID_PREFIX: Readonly<Record<string, string>> = {
  active: 'sys_active_',
  focus: 'sys_focus_',
  hull: 'sys_hull_',
  warhead: 'sys_warhead_',
  tactical: 'sys_tac_',
};

describe('Refit v2 Catalog — §5 System Modules', () => {
  it('defines 23 single-rank modules with ordinals 0..22 in 5 categories', () => {
    expect(SYSTEM_MODULE_ORDER).toEqual([
      'sys_active_afterburner',
      'sys_active_echo',
      'sys_active_stasis',
      'sys_active_hijack',
      'sys_focus_strafe_rails',
      'sys_focus_knife_edge',
      'sys_focus_tractor',
      'sys_hull_heavy_plating',
      'sys_hull_reactive_armor',
      'sys_hull_ram_prow',
      'sys_hull_graze_battery',
      'sys_warhead_carpet_run',
      'sys_warhead_split_charges',
      'sys_warhead_demolition',
      'sys_tac_point_defense',
      'sys_tac_salvage_rig',
      'sys_tac_gold_rush',
      'sys_hull_vector_thrusters',
      'sys_tac_sabot_core',
      'sys_focus_dive_planes',
      'sys_focus_flywheel',
      'sys_hull_breakaway',
      'sys_warhead_reserve_pump',
    ]);
    expect(Object.keys(SYSTEM_MODULES).sort()).toEqual([...SYSTEM_MODULE_ORDER].sort());
    SYSTEM_MODULE_ORDER.forEach((id, ord) => {
      const def = SYSTEM_MODULES[id];
      expect(def.id).toBe(id);
      expect(def.ordinal).toBe(ord);
      expect(moduleMaskBit(id)).toBe(1 << ord);
      expect(id.startsWith(MODULE_ID_PREFIX[def.category] ?? '?')).toBe(true);
      expect(isActiveModule(id)).toBe(def.category === 'active');
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.summary.length).toBeGreaterThan(0);
    });
    const counts: Record<string, number> = {};
    for (const id of SYSTEM_MODULE_ORDER) counts[SYSTEM_MODULES[id].category] = (counts[SYSTEM_MODULES[id].category] ?? 0) + 1;
    expect(counts).toEqual({ active: 4, focus: 5, hull: 6, warhead: 4, tactical: 4 });
    expect(SYSTEM_MODULE_CATEGORIES).toEqual(['active', 'focus', 'hull', 'warhead', 'tactical']);
    expect(MAX_SYSTEM_MODULES).toBe(6);
    expect(MAX_ACTIVE_MODULES).toBe(1);
    expect(moduleMaskOf(SYSTEM_MODULE_ORDER)).toBe((1 << 23) - 1);
  });

  it('every module carries the compile-time safety literals (0 weapon DPS) and integer effects', () => {
    for (const id of SYSTEM_MODULE_ORDER) {
      const def = SYSTEM_MODULES[id];
      expect(def.weaponDamageBps).toBe(0);
      expect(def.grantsShieldCharge).toBe(false);
      expect(def.bypassesCapacitorFloor).toBe(false);
      expect(def.grantsExtraLife).toBe(false);
      expect(def.erasesStandardBullets).toBe(false);
      for (const [k, v] of Object.entries(def)) if (typeof v === 'number') expect(Number.isInteger(v), `${id}.${k}`).toBe(true);
      // Only Heavy Plating adds a (empty) shield slot; nothing else touches shields.
      expect(def.maxShieldChargesDelta).toBe(id === 'sys_hull_heavy_plating' ? 1 : 0);
    }
  });

  it('matches the §5 first-pass integer effects', () => {
    const m = SYSTEM_MODULES;
    expect(m.sys_active_afterburner.flags).toBe(SYS_FLAG.AFTERBURNER_DASH);
    expect([m.sys_hull_heavy_plating.maxShieldChargesDelta, m.sys_hull_heavy_plating.moveSpeedBonusBps, m.sys_hull_heavy_plating.flags]).toEqual([1, -1_000, 0]);
    // balance-v5: Vector Thrusters is the +10% mirror of Heavy Plating's speed term — stat-only, any chassis.
    expect([m.sys_hull_vector_thrusters.moveSpeedBonusBps, m.sys_hull_vector_thrusters.flags, m.sys_hull_vector_thrusters.eligibility]).toEqual([1_000, 0, 'any']);
    expect(m.sys_hull_vector_thrusters.name).toBe('Vector Thrusters');
    expect(m.sys_hull_vector_thrusters.ordinal).toBe(17);
    expect(m.sys_tac_sabot_core).toMatchObject({ ordinal: 18, name: 'Sabot Core', eligibility: 'any', flags: SYS_FLAG.SABOT_CORE });
    expect(SYS_FLAG.SABOT_CORE).toBe(1 << 16);
    expect(m.sys_focus_dive_planes).toMatchObject({ eligibility: 'any', flags: SYS_FLAG.DIVE_PLANES });
    expect(m.sys_focus_flywheel).toMatchObject({ eligibility: 'any', flags: SYS_FLAG.FLYWHEEL });
    expect(m.sys_hull_breakaway).toMatchObject({ eligibility: 'any', flags: SYS_FLAG.BREAKAWAY_MOUNTS });
    expect(m.sys_warhead_reserve_pump).toMatchObject({ eligibility: 'requires_bomb_bay', flags: SYS_FLAG.RESERVE_PUMP });
    expect([SYS_FLAG.DIVE_PLANES, SYS_FLAG.FLYWHEEL, SYS_FLAG.BREAKAWAY_MOUNTS, SYS_FLAG.RESERVE_PUMP])
      .toEqual([1 << 17, 1 << 18, 1 << 19, 1 << 20]);
    expect([m.sys_hull_reactive_armor.shatterLockoutDeltaTicks, m.sys_hull_reactive_armor.flags]).toEqual([-60, SYS_FLAG.REACTIVE_ARMOR]);
    expect([m.sys_focus_tractor.tractorRadiusFx, m.sys_focus_tractor.flags]).toEqual([24_576, SYS_FLAG.TRACTOR_FOCUS]);
    expect(m.sys_tac_point_defense.flags).toBe(SYS_FLAG.POINT_DEFENSE_DRONE);
    const prm = SYSTEM_MODULE_PARAMS;
    expect([prm.afterburnerDashTicks, prm.afterburnerDashSpeedBps, prm.afterburnerCooldownTicks]).toEqual([12, 26_000, 120]);
    expect([prm.knifeEdgeGrazeRadiusFx, prm.knifeEdgeGrazeMult]).toEqual([2_048, 3]);
    expect([prm.reactiveArmorRadiusFx, prm.reactiveArmorPushFx, prm.reactiveArmorDamageSub]).toEqual([18_432, 6_144, 4_000]);
    expect([prm.ramProwDamageSub, prm.ramProwLightAirMaxHpSub, prm.ramProwPushFx]).toEqual([20_000, 20_000, 12_288]);
    expect([prm.grazeBatteryMult, prm.grazeBatteryPartnerRangeFx]).toEqual([3, 16_384]);
    expect(prm.demolitionHardpointMult).toBe(3);
    expect([prm.pointDefenseCooldownTicks, prm.pointDefenseRangeFx]).toEqual([24, 24_576]);
    expect([prm.goldRushChainMaxBps, prm.goldRushTopSteps]).toEqual([40_000, 2]);
    expect(prm.divePlanesSpeedBps).toBe(8_750);
    expect([prm.flywheelQualifyTicks, prm.flywheelCoastTicks]).toEqual([48, 10]);
    expect([prm.breakawayDurationTicks, prm.breakawaySpeedPerEmptyFx]).toEqual([90, 96]);
    expect([prm.reservePumpEmptyBps, prm.reservePumpLoadedBps]).toEqual([5_000, 1_250]);
    // The sim twins mirror the content tables exactly.
    expect(SIM_SYS_FLAG).toEqual(SYS_FLAG);
    expect(SIM_SYSTEM_MODULE_PARAMS).toEqual(SYSTEM_MODULE_PARAMS);
  });

  it('SYS_FLAG holds 21 distinct single bits, each owned by exactly one module (Heavy Plating and Vector Thrusters are stat-only)', () => {
    const bits = Object.values(SYS_FLAG);
    expect(bits).toHaveLength(21);
    expect(new Set(bits).size).toBe(21);
    for (const b of bits) {
      expect(b & (b - 1)).toBe(0);
      expect(SYSTEM_MODULE_ORDER.filter((id) => (SYSTEM_MODULES[id].flags & b) !== 0)).toHaveLength(1);
    }
    expect(SYSTEM_MODULE_ORDER.filter((id) => SYSTEM_MODULES[id].flags === 0)).toEqual(['sys_hull_heavy_plating', 'sys_hull_vector_thrusters']);
  });

  it('chassis eligibility: Wasp hides the 4 Warheads (pool 19), Bulwark hides Heavy Plating (pool 22), others see all 23', () => {
    const hidden = (w: WeaponId): SystemModuleId[] => SYSTEM_MODULE_ORDER.filter((id) => !isModuleEligibleForPlane(id, w));
    expect(hidden('wpn_seeker')).toEqual(['sys_warhead_carpet_run', 'sys_warhead_split_charges', 'sys_warhead_demolition', 'sys_warhead_reserve_pump']);
    expect(hidden('wpn_flame')).toEqual(['sys_hull_heavy_plating']);
    expect(hidden('wpn_beam')).toEqual([]);
    expect(hidden('wpn_spread')).toEqual([]);
    expect(hidden('wpn_flamer')).toEqual([]);
    expect(hidden('wpn_chakram')).toEqual([]);
    const pool = (w: WeaponId): number => SYSTEM_MODULE_ORDER.length - hidden(w).length;
    expect(ALL_WEAPONS.map((w) => [w, pool(w)])).toEqual([
      ['wpn_seeker', 19],
      ['wpn_beam', 23],
      ['wpn_spread', 23],
      ['wpn_flamer', 23],
      ['wpn_flame', 22],
      ['wpn_chakram', 23],
    ]);
  });

  it('safety caps match §5 and the live sim constants', () => {
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(SIM_MAX_CAPACITOR_BONUS_BPS);
    expect(MIN_CAPACITOR_BONUS_BPS).toBe(-1_500);
    expect(MAX_MOVE_SPEED_FX).toBe(864);
    expect(MAX_GRAZE_RADIUS_FX).toBe(6_144);
    expect(MAX_TRACTOR_RADIUS_FX).toBe(24_576);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBe(120);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBe(SimPilotStats.MIN_SHATTER_LOCKOUT_TICKS);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBeLessThan(BASE_SHATTER_LOCKOUT_TICKS);
    expect(MIN_CHARGE_RECHARGE_TICKS_V4).toBe(2_400);
    expect(MIN_CHARGE_RECHARGE_TICKS_V4).toBe(SIM_MIN_CHARGE_RECHARGE_TICKS_V4);
    expect(BASE_SHATTER_LOCKOUT_TICKS).toBe(CAPACITOR_LOCKOUT_TICKS);
    expect(BASE_PICKUP_COLLECT_RADIUS_FX).toBe(PLAYER_PICKUP_R_FX);
    expect(MAX_SHIELD_CHARGES_V4).toBe(2);
    expect(MAX_BOMBS_V4).toBe(4);
  });

  it('sim-side pilot-stat caps (@sim/state/pilotStats) mirror the content caps exactly', () => {
    expect(SimPilotStats.MIN_CAPACITOR_BONUS_BPS).toBe(MIN_CAPACITOR_BONUS_BPS);
    expect(SimPilotStats.MAX_MOVE_SPEED_FX).toBe(MAX_MOVE_SPEED_FX);
    expect(SimPilotStats.MAX_GRAZE_RADIUS_FX).toBe(MAX_GRAZE_RADIUS_FX);
    expect(SimPilotStats.MAX_TRACTOR_RADIUS_FX).toBe(MAX_TRACTOR_RADIUS_FX);
    expect(SimPilotStats.MIN_SHATTER_LOCKOUT_TICKS).toBe(MIN_SHATTER_LOCKOUT_TICKS);
    expect(SimPilotStats.MAX_SHIELD_CHARGES_V4).toBe(MAX_SHIELD_CHARGES_V4);
    expect(SimPilotStats.MAX_BOMBS_V4).toBe(MAX_BOMBS_V4);
  });
});

/* ------------------------------------------------------------------ */
/* §2.4 Refit schedules, par builds & Doctrine Kits                    */
/* ------------------------------------------------------------------ */

describe('v0.7 Catalog — §2.4 Refit schedules & par builds', () => {
  it('Core Schedule B: S5 doubles up, S9 and S10 skip the bay, eight pauses total', () => {
    expect(CORE_REFIT_SCHEDULE.map((e) => e.sectorId)).toEqual(CONTENT_REGISTRY.sectorOrder);
    let overhauls = 0;
    CORE_REFIT_SCHEDULE.forEach((e, i) => {
      expect(e.sectorIndex).toBe(i);
      expect(PAR_BUILD_BY_SECTOR[i]?.parOverhaulCount).toBe(overhauls);
      overhauls += e.postBossSlots.filter((slot) => slot === 'overhaul').length;
      if (i < 8) {
        const slots = i % 2 === 0 ? ['overhaul'] : ['module'];
        if (i === 4) slots.push('overhaul');
        expect(e.postBossSlots).toEqual(slots);
        expect(e.deferCrateToPostBoss).toBe(true);
        expect(e.refitTrigger).toBe('boss_defeat');
      } else {
        expect(e.postBossSlots).toEqual([]);
        expect(e.deferCrateToPostBoss).toBe(false);
        expect(e.refitTrigger).toBe('none');
      }
    });
    expect(overhauls).toBe(5);
    expect(CORE_REFIT_SCHEDULE.filter((e) => e.zeppelinCrateModule).map((e) => e.sectorIndex)).toEqual([0, 3, 5, 7]);
    const modals = CORE_REFIT_SCHEDULE.filter((e) => e.postBossSlots.length > 0).length;
    expect(modals).toBe(CORE_MAX_REFIT_MODALS);
    expect(CORE_MAX_REFIT_MODALS).toBe(8);
  });

  it('Classic C1–C10: odd stages Overhaul, even stages Module, C1 opens on stageClearedCleanly, C10 none → 9 pauses', () => {
    expect(CLASSIC_REFIT_SCHEDULE.map((e) => e.sectorId)).toEqual(CONTENT_REGISTRY.classicSectorOrder);
    CLASSIC_REFIT_SCHEDULE.forEach((e, i) => {
      expect(e.sectorIndex).toBe(i);
      if (i === 9) {
        expect(e.postBossSlots).toEqual([]);
        expect(e.deferCrateToPostBoss).toBe(false);
      } else {
        expect(e.postBossSlots).toEqual(i % 2 === 0 ? ['overhaul'] : ['module']);
        expect(e.deferCrateToPostBoss).toBe(true);
      }
    });
    const c1 = CLASSIC_REFIT_SCHEDULE[0];
    expect(c1?.hasEndBoss).toBe(false);
    expect(c1?.refitTrigger).toBe('stage_cleared_cleanly');
    expect(c1?.postBossSlots).toEqual(['overhaul']);
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.zeppelinAuthored).map((e) => e.sectorId)).toEqual([
      'classic_s1',
      'classic_s2',
      'classic_s5',
      'classic_s6',
      'classic_s8',
    ]);
    expect(CLASSIC_REFIT_PAUSES).toBe(9);
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.postBossSlots.length > 0)).toHaveLength(CLASSIC_REFIT_PAUSES);
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.postBossSlots[0] === 'overhaul')).toHaveLength(5);
    expect(refitScheduleFor('classic_s1')).toBe(c1);
    expect(refitScheduleFor('sec_6_sky_citadel')).toBe(CORE_REFIT_SCHEDULE[5]);
    expect(refitScheduleFor('sec_10_apex_overlord')).toBe(CORE_REFIT_SCHEDULE[9]);
  });

  it('PAR_BUILD_BY_SECTOR, Threat 0–5 par modules (D-096) and Arcade Pure multiplier', () => {
    expect(PAR_BUILD_BY_SECTOR.map((p) => [p.parWeaponLevel, p.parOverhaulCount, p.parModuleCount])).toEqual([
      [3, 0, 0],
      [4, 1, 1],
      [5, 1, 2],
      [5, 2, 2],
      [6, 2, 4],
      [6, 4, 4],
      [6, 4, 6],
      [6, 5, 6],
      [6, 5, 6],
      [6, 5, 6],
    ]);
    for (const par of PAR_BUILD_BY_SECTOR) expect(par.parModuleCount).toBeLessThanOrEqual(MAX_SYSTEM_MODULES);
    for (let s = 0; s < 10; s++) {
      for (const t of [0, 1, 2, 3, 4, 5]) expect(effectiveParModuleCount(s, t)).toBe(PAR_BUILD_BY_SECTOR[s]?.parModuleCount);
    }
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => effectiveParModuleCount(s, 5))).toEqual([0, 1, 2, 2, 4, 4, 6, 6, 6, 6]);
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(8_500);
  });
});

/** Refit v2 family keys by family index (0 Focus, 1 Flight, 2 Role) — the kit-id suffixes. */
const KIT_FAMILY_KEYS: Record<WeaponId, readonly [string, string, string]> = {
  wpn_seeker: ['vector', 'whip', 'escort'],
  wpn_spread: ['buckshot', 'slipstream', 'flak'],
  wpn_flame: ['lance', 'napalm', 'backdraft'],
  wpn_beam: ['rail', 'refr', 'arc'],
  wpn_flamer: ['dragon', 'hydra', 'nova'],
  wpn_chakram: ['sawlance', 'slingshot', 'aegis'],
};

/** §7 primary / secondary family and the 6 Modules (short names) of every kit. */
const KIT_SPEC: Readonly<Record<DoctrineKitId, readonly [number, number, string, readonly string[]]>> = {
  kit_seeker_vector: [0, 1, 'Vector Wing', ['active_echo', 'focus_strafe_rails', 'focus_knife_edge', 'hull_heavy_plating', 'tac_point_defense', 'focus_tractor']],
  kit_seeker_whip: [1, 0, 'Whip Lash', ['active_stasis', 'focus_knife_edge', 'hull_graze_battery', 'focus_strafe_rails', 'tac_point_defense', 'hull_heavy_plating']],
  kit_seeker_escort: [2, 0, 'Static Escort', ['active_echo', 'tac_point_defense', 'hull_reactive_armor', 'focus_tractor', 'tac_salvage_rig', 'hull_heavy_plating']],
  kit_beam_rail: [0, 1, 'Pin & Pierce', ['active_echo', 'focus_strafe_rails', 'warhead_demolition', 'warhead_split_charges', 'focus_knife_edge', 'hull_heavy_plating']],
  kit_beam_refr: [1, 0, 'Prism Sweeper', ['active_afterburner', 'focus_strafe_rails', 'hull_reactive_armor', 'tac_gold_rush', 'focus_tractor', 'hull_heavy_plating']],
  kit_beam_arc: [2, 1, 'Tesla Weaver', ['active_hijack', 'tac_point_defense', 'tac_salvage_rig', 'tac_gold_rush', 'focus_tractor', 'hull_reactive_armor']],
  kit_spread_buckshot: [0, 1, 'Knife Fighter', ['active_afterburner', 'hull_ram_prow', 'hull_heavy_plating', 'tac_gold_rush', 'warhead_split_charges', 'focus_tractor']],
  kit_spread_slipstream: [1, 0, 'Slipstream Ace', ['active_afterburner', 'focus_strafe_rails', 'focus_knife_edge', 'hull_ram_prow', 'warhead_carpet_run', 'tac_salvage_rig']],
  kit_spread_flak: [2, 1, 'Flak Wing', ['active_stasis', 'tac_point_defense', 'warhead_carpet_run', 'focus_knife_edge', 'hull_reactive_armor', 'tac_salvage_rig']],
  kit_flame_lance: [0, 1, 'Bunker Buster', ['active_echo', 'focus_strafe_rails', 'warhead_demolition', 'hull_reactive_armor', 'hull_ram_prow', 'tac_salvage_rig']],
  kit_flame_napalm: [1, 0, 'Rolling Barrage', ['active_stasis', 'focus_strafe_rails', 'warhead_demolition', 'warhead_carpet_run', 'hull_reactive_armor', 'focus_tractor']],
  kit_flame_backdraft: [2, 0, 'Flak Bastion', ['active_hijack', 'hull_reactive_armor', 'hull_ram_prow', 'tac_point_defense', 'warhead_carpet_run', 'focus_tractor']],
  kit_flamer_dragon: [0, 1, 'Dragon Rider', ['active_stasis', 'focus_knife_edge', 'focus_strafe_rails', 'hull_graze_battery', 'hull_reactive_armor', 'tac_point_defense']],
  kit_flamer_hydra: [1, 0, 'Hydra Weaver', ['active_afterburner', 'hull_ram_prow', 'hull_heavy_plating', 'focus_knife_edge', 'warhead_split_charges', 'focus_tractor']],
  kit_flamer_nova: [2, 1, 'Firebomber', ['active_afterburner', 'warhead_carpet_run', 'warhead_split_charges', 'warhead_demolition', 'tac_salvage_rig', 'tac_gold_rush']],
  kit_chakram_sawlance: [0, 1, 'Saw Lance', ['active_echo', 'focus_strafe_rails', 'focus_knife_edge', 'warhead_demolition', 'hull_heavy_plating', 'focus_tractor']],
  kit_chakram_slingshot: [1, 0, 'Boomerang Ace', ['active_afterburner', 'focus_strafe_rails', 'hull_vector_thrusters', 'focus_knife_edge', 'warhead_split_charges', 'tac_gold_rush']],
  kit_chakram_aegis: [2, 1, 'Relay Guard', ['active_stasis', 'tac_point_defense', 'hull_reactive_armor', 'warhead_carpet_run', 'focus_tractor', 'hull_heavy_plating']],
};

describe('Refit v2 Catalog — §7 Doctrine Kits', () => {
  it('defines 18 kits (6 planes × 3 families) keyed kit_<plane>_<familyKey> in family order', () => {
    expect(DOCTRINE_KIT_ORDER).toHaveLength(18);
    expect(Object.keys(DOCTRINE_KITS).sort()).toEqual([...DOCTRINE_KIT_ORDER].sort());
    expect([...DOCTRINE_KIT_ORDER].sort()).toEqual(Object.keys(KIT_SPEC).sort());
    for (const weaponId of ALL_WEAPONS) {
      const kits = DOCTRINE_KIT_ORDER.filter((k) => DOCTRINE_KITS[k].weaponId === weaponId);
      expect(kits.map((k) => DOCTRINE_KITS[k].familyIndex)).toEqual([0, 1, 2]);
      for (const k of kits) {
        const kit = DOCTRINE_KITS[k];
        expect(k).toBe(`kit_${WEAPON_PLANES[weaponId].shortKey}_${KIT_FAMILY_KEYS[weaponId][kit.familyIndex]}`);
        expect(kit.name).toBe(KIT_SPEC[k][2]);
        expect(kit.tagline.length).toBeGreaterThan(0);
      }
    }
  });

  it.each([...DOCTRINE_KIT_ORDER])('%s: §7 5-pick 1-Capstone order + 6 chassis-legal modules, Active first', (kitId: DoctrineKitId) => {
    const kit = DOCTRINE_KITS[kitId];
    const [primary, secondary, , modules] = KIT_SPEC[kitId];
    expect(kit.familyIndex).toBe(primary);
    // Primary I, primary II, secondary I, primary III, secondary II.
    expect(kit.overhaulBitOrder).toEqual([
      upgradeBit(primary, 1),
      upgradeBit(primary, 2),
      upgradeBit(secondary, 1),
      upgradeBit(primary, 3),
      upgradeBit(secondary, 2),
    ]);
    let mask = 0;
    for (const bit of kit.overhaulBitOrder) {
      // Every pick must be the deterministic next rank offered in its family.
      expect(nextUpgradeInFamily(kit.weaponId, Math.floor(bit / 3), mask)?.bit).toBe(bit);
      mask |= 1 << bit;
      expect(isLegalUpgradeMask(mask)).toBe(true);
    }
    expect(capstoneCount(mask)).toBe(1);

    expect(kit.moduleOrder).toEqual(modules.map((m) => `sys_${m}`));
    expect(kit.moduleOrder).toHaveLength(MAX_SYSTEM_MODULES);
    expect(new Set(kit.moduleOrder).size).toBe(MAX_SYSTEM_MODULES);
    expect(kit.moduleOrder.map((m) => isActiveModule(m))).toEqual([true, false, false, false, false, false]);
    for (const m of kit.moduleOrder) expect(isModuleEligibleForPlane(m, kit.weaponId), `${kitId} ${m}`).toBe(true);

    for (const par of PAR_BUILD_BY_SECTOR) {
      const r = resolveKitAtPar(kitId, par.parOverhaulCount, par.parModuleCount);
      expect(r.weaponId).toBe(kit.weaponId);
      expect(upgradeCount(r.upgradeMask)).toBe(par.parOverhaulCount);
      expect(isLegalUpgradeMask(r.upgradeMask)).toBe(true);
      expect(r.modules).toEqual(kit.moduleOrder.slice(0, par.parModuleCount));
      expect(r.moduleMask).toBe(moduleMaskOf(r.modules));
    }
    const clamped = resolveKitAtPar(kitId, 99, 99);
    expect(clamped.upgradeMask).toBe(mask);
    expect(clamped.modules).toHaveLength(6);
    expect(resolveKitAtPar(kitId, -1, -1).upgradeMask).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* v07SimTypes code tables                                              */
/* ------------------------------------------------------------------ */

describe('v0.7 Catalog — v07SimTypes contracts', () => {
  it('DraftAction u8 codes form a 14-value bijection 0..13', () => {
    const actions = Object.keys(DRAFT_ACTION_CODE) as DraftAction[];
    expect(actions).toHaveLength(14);
    expect(DRAFT_ACTION_COUNT).toBe(14);
    expect(CODE_TO_DRAFT_ACTION).toHaveLength(14);
    for (const a of actions) expect(CODE_TO_DRAFT_ACTION[DRAFT_ACTION_CODE[a]]).toBe(a);
    expect(actions.map((a) => DRAFT_ACTION_CODE[a]).sort((x, y) => x - y)).toEqual([...Array(14).keys()]);
    expect(isDraftActionCode(13)).toBe(true);
    expect(isDraftActionCode(14)).toBe(false);
    expect(isDraftActionCode(-1)).toBe(false);
  });

  it('shot behavior and FUSE_MODE bitmask values', () => {
    expect(SHOT_BEHAVIOR).toEqual({ STANDARD: 0, FUSE: 1, ANCHOR: 2, ORBIT: 3 });
    expect(FUSE_MODE).toEqual({ NONE: 0, PROXY: 1, TIMER: 2, RANGE_END: 4, ON_HIT: 8 });
  });
});

/* ------------------------------------------------------------------ */
/* derivePilotStats & clampPilotResourcesToStats                       */
/* ------------------------------------------------------------------ */

function freshBlock(): PilotStatBlock {
  return defaults('wpn_spread');
}

describe('v0.7 Catalog — derivePilotStats & resource clamping', () => {
  it.each(ALL_WEAPONS)('%s: zero modules equals createDefaultPilotStatBlock and the §2.1 chassis', (id) => {
    const out = freshBlock();
    const ret = derive(out, id, 0);
    expect(ret).toBe(out);
    expect(out).toEqual(defaults(id));
    const plane = WEAPON_PLANES[id];
    expect(out.hitboxRadiusFx).toBe(plane.hitboxRadiusFx);
    expect(out.moveSpeedFx).toBe(plane.moveSpeedFx);
    expect(out.focusSpeedFx).toBe(plane.focusSpeedFx);
    expect(out.grazeRadiusFx).toBe(plane.grazeRadiusFx);
    expect(out.maxShieldCharges).toBe(plane.maxShieldCharges);
    expect(out.maxBombs).toBe(plane.maxBombs);
    expect(out.capacitorRateBonusBps).toBe(plane.capacitorRateBonusBps);
    expect(out.shatterLockoutTicks).toBe(180);
    expect(out.minRechargeTicks).toBe(2_400);
    expect(out.tractorRadiusFx).toBe(0);
    expect(out.pickupCollectRadiusFx).toBe(3_072);
    expect(out.systemFlags).toBe(0);
  });

  it.each(ALL_WEAPONS)('%s enforces every cap across all stat-mutating module subsets and flag-only modules (even move, exact 50% focus)', (id) => {
    const out = freshBlock();
    const base = derive(freshBlock(), id, 0);
    const plane = WEAPON_PLANES[id];

    const assertCaps = (mask: number): void => {
      derive(out, id, mask);
      if (
        out.hitboxRadiusFx !== plane.hitboxRadiusFx ||
        (out.moveSpeedFx & 1) !== 0 ||
        out.moveSpeedFx > MAX_MOVE_SPEED_FX ||
        out.focusSpeedFx * 2 !== out.moveSpeedFx ||
        out.grazeRadiusFx !== plane.grazeRadiusFx ||
        out.maxShieldCharges > MAX_SHIELD_CHARGES_V4 ||
        out.maxShieldCharges < plane.maxShieldCharges ||
        out.maxBombs !== plane.maxBombs ||
        out.capacitorRateBonusBps !== plane.capacitorRateBonusBps ||
        out.grazeCapBonusBps !== 0 ||
        out.killCapBonusBps !== 0 ||
        out.emergencyCapBonusBps !== 0 ||
        out.bombFragRateBonusBps !== 0 ||
        out.shatterLockoutTicks < MIN_SHATTER_LOCKOUT_TICKS ||
        out.minRechargeTicks !== MIN_CHARGE_RECHARGE_TICKS_V4 ||
        out.tractorRadiusFx > MAX_TRACTOR_RADIUS_FX ||
        out.pickupCollectRadiusFx !== PLAYER_PICKUP_R_FX
      ) {
        throw new Error(`${id} mask=${mask.toString(2)} violates caps: ${JSON.stringify(out)}`);
      }
    };

    const numericChanged = (a: PilotStatBlock, b: PilotStatBlock): boolean =>
      a.hitboxRadiusFx !== b.hitboxRadiusFx ||
      a.moveSpeedFx !== b.moveSpeedFx ||
      a.focusSpeedFx !== b.focusSpeedFx ||
      a.grazeRadiusFx !== b.grazeRadiusFx ||
      a.maxShieldCharges !== b.maxShieldCharges ||
      a.maxBombs !== b.maxBombs ||
      a.capacitorRateBonusBps !== b.capacitorRateBonusBps ||
      a.grazeCapBonusBps !== b.grazeCapBonusBps ||
      a.killCapBonusBps !== b.killCapBonusBps ||
      a.emergencyCapBonusBps !== b.emergencyCapBonusBps ||
      a.bombFragRateBonusBps !== b.bombFragRateBonusBps ||
      a.shatterLockoutTicks !== b.shatterLockoutTicks ||
      a.minRechargeTicks !== b.minRechargeTicks ||
      a.tractorRadiusFx !== b.tractorRadiusFx ||
      a.pickupCollectRadiusFx !== b.pickupCollectRadiusFx;

    // Dynamically partition modules into stat-mutating vs flag-only (so any future stat-mutating module is auto-included).
    const statBits: number[] = [];
    const flagBits: number[] = [];
    let allFlagOnlyMask = 0;
    for (const modId of SYSTEM_MODULE_ORDER) {
      const def = TABLES.systemModules[modId];
      const bit = 1 << def.ordinal;
      const declaredStat =
        def.maxShieldChargesDelta !== 0 ||
        def.shatterLockoutDeltaTicks !== 0 ||
        def.moveSpeedBonusBps !== 0 ||
        def.tractorRadiusFx !== 0;
      derive(out, id, bit);
      if (declaredStat || numericChanged(out, base)) {
        statBits.push(bit);
      } else {
        flagBits.push(bit);
        allFlagOnlyMask |= bit;
        assertCaps(bit);
      }
    }
    // Verify all flag-only modules combined still leave numeric stats identical to base.
    assertCaps(allFlagOnlyMask);
    expect(numericChanged(out, base)).toBe(false);

    // Exhaustively check all 2^k subsets of stat-mutating modules: bare, OR'd with all flag-only modules,
    // OR'd with every single flag-only module, and OR'd with every unordered pair of flag-only modules.
    const subsets = 1 << statBits.length;
    for (let s = 0; s < subsets; s++) {
      let statMask = 0;
      for (let i = 0; i < statBits.length; i++) {
        if ((s & (1 << i)) !== 0) statMask |= statBits[i]!;
      }
      assertCaps(statMask);
      assertCaps(statMask | allFlagOnlyMask);
      for (let a = 0; a < flagBits.length; a++) {
        const withA = statMask | flagBits[a]!;
        assertCaps(withA);
        for (let b = a + 1; b < flagBits.length; b++) {
          assertCaps(withA | flagBits[b]!);
        }
      }
    }
  });

  it('pins §5 worked examples (Heavy Plating speed / shield, Bulwark shield cap, Reactive Armor lockout, Tractor Focus)', () => {
    const b = (m: readonly SystemModuleId[]): number => moduleMaskOf(m);
    const out = freshBlock();

    // Heavy Plating: -10% speed (even-quantized, Focus exactly half), +1 empty shield slot.
    derive(out, 'wpn_spread', b(['sys_hull_heavy_plating']));
    expect([out.moveSpeedFx, out.focusSpeedFx, out.maxShieldCharges]).toEqual([706, 353, 2]);
    derive(out, 'wpn_seeker', b(['sys_hull_heavy_plating']));
    expect([out.moveSpeedFx, out.focusSpeedFx, out.maxShieldCharges]).toEqual([634, 317, 2]);
    // Bulwark already holds 2: the (ineligible) plating can never exceed the 2-shield ceiling.
    derive(out, 'wpn_flame', b(['sys_hull_heavy_plating']));
    expect(out.maxShieldCharges).toBe(2);
    expect(out.capacitorRateBonusBps).toBe(0);

    // balance-v5: Vector Thrusters +10% (even-quantized, Focus exactly half) on every chassis, under the 864 cap.
    for (const id of ALL_WEAPONS) {
      const base = WEAPON_PLANES[id].moveSpeedFx;
      const boosted = (base + Math.trunc(base / 10)) & ~1;
      derive(out, id, b(['sys_hull_vector_thrusters']));
      expect([out.moveSpeedFx, out.focusSpeedFx], id).toEqual([boosted, boosted >> 1]);
      expect(boosted, id).toBeLessThanOrEqual(MAX_MOVE_SPEED_FX);
      // With Heavy Plating the two bps terms cancel to the bare chassis.
      derive(out, id, b(['sys_hull_vector_thrusters', 'sys_hull_heavy_plating']));
      expect([out.moveSpeedFx, out.focusSpeedFx], id).toEqual([base, base >> 1]);
    }
    derive(out, 'wpn_spread', b(['sys_hull_vector_thrusters']));
    expect([out.moveSpeedFx, out.focusSpeedFx, out.maxShieldCharges, out.systemFlags]).toEqual([862, 431, 1, 0]);

    derive(out, 'wpn_beam', b(['sys_hull_reactive_armor', 'sys_focus_tractor', 'sys_tac_point_defense']));
    expect([out.shatterLockoutTicks, out.tractorRadiusFx, out.pickupCollectRadiusFx]).toEqual([120, 24_576, 3_072]);
    const view = { combatStats: out, moduleMask: b(['sys_hull_reactive_armor', 'sys_focus_tractor', 'sys_tac_point_defense']) };
    expect(effectiveCapacitorRateBps(view)).toBe(12_500);
    expect(hasSystemModule(view, 'sys_focus_tractor', TABLES)).toBe(true);
    expect(hasSystemModule(view, 'sys_hull_heavy_plating', TABLES)).toBe(false);
    expect(hasSystemFlag(view, SYS_FLAG.REACTIVE_ARMOR | SYS_FLAG.TRACTOR_FOCUS | SYS_FLAG.POINT_DEFENSE_DRONE)).toBe(true);
    expect(out.systemFlags).toBe(SYS_FLAG.REACTIVE_ARMOR | SYS_FLAG.TRACTOR_FOCUS | SYS_FLAG.POINT_DEFENSE_DRONE);
    expect(hasSystemFlag(view, SYS_FLAG.AFTERBURNER_DASH)).toBe(false);

    // Wasp keeps a locked bomb bay whatever it equips.
    derive(out, 'wpn_seeker', b(['sys_warhead_demolition', 'sys_warhead_split_charges']));
    expect(out.maxBombs).toBe(0);
  });

  it('read-only accessors mirror the stat block', () => {
    for (const id of ALL_WEAPONS) {
      const mask = moduleMaskOf(SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, id)).slice(0, 6));
      const p = { combatStats: derive(freshBlock(), id, mask), moduleMask: mask };
      expect(pilotHitboxRadiusFx(p)).toBe(WEAPON_PLANES[id].hitboxRadiusFx);
      expect(effectiveMoveSpeedFx(p)).toBe(p.combatStats.moveSpeedFx);
      expect(effectiveFocusSpeedFx(p)).toBe(p.combatStats.moveSpeedFx >> 1);
      expect(effectiveGrazeRadiusFx(p)).toBe(p.combatStats.grazeRadiusFx);
      expect(effectiveMaxShieldCharges(p)).toBe(p.combatStats.maxShieldCharges);
      expect(effectiveMaxBombs(p)).toBe(p.combatStats.maxBombs);
      expect(effectiveShatterLockoutTicks(p)).toBe(p.combatStats.shatterLockoutTicks);
      expect(effectiveMinRechargeTicks(p)).toBe(p.combatStats.minRechargeTicks);
      expect(effectiveTractorRadiusFx(p)).toBe(p.combatStats.tractorRadiusFx);
      expect(effectivePickupCollectRadiusFx(p)).toBe(p.combatStats.pickupCollectRadiusFx);
      expect(effectiveCapacitorRateBps(p)).toBe(BPS_ONE + p.combatStats.capacitorRateBonusBps);
    }
  });

  it('SWAP clamping trims held shields/bombs without granting resources or resetting cooldowns', () => {
    const b = (m: readonly SystemModuleId[]): number => moduleMaskOf(m);

    // Shrike with Heavy Plating holding 2 charges swaps the plating out → clamps to 1.
    const shrike = {
      shieldCharges: 2,
      bombs: 2,
      chargeMintCooldownTicks: 777,
      capacitorLockoutTicks: 55,
      combatStats: derive(freshBlock(), 'wpn_spread', b(['sys_hull_heavy_plating'])),
    };
    derive(shrike.combatStats, 'wpn_spread', b(['sys_focus_strafe_rails']));
    clampPilotResourcesToStats(shrike);
    expect([shrike.shieldCharges, shrike.bombs]).toEqual([1, 2]);
    expect([shrike.chargeMintCooldownTicks, shrike.capacitorLockoutTicks]).toEqual([777, 55]);

    // A held bomb above the chassis bay is trimmed (Fire Shark holds 3 at most).
    const shark = { shieldCharges: 0, bombs: 4, combatStats: defaults('wpn_flamer') };
    clampPilotResourcesToStats(shark);
    expect([shark.shieldCharges, shark.bombs]).toEqual([0, 3]);

    // Bulwark keeps both native charges through any SWAP; never refills.
    const bulwark = { shieldCharges: 2, bombs: 1, combatStats: defaults('wpn_flame') };
    derive(bulwark.combatStats, 'wpn_flame', b(['sys_tac_point_defense']));
    clampPilotResourcesToStats(bulwark);
    expect([bulwark.shieldCharges, bulwark.bombs]).toEqual([2, 1]);

    // Wasp always clamps bombs to 0.
    const wasp = { shieldCharges: 1, bombs: 2, combatStats: defaults('wpn_seeker') };
    clampPilotResourcesToStats(wasp);
    expect([wasp.shieldCharges, wasp.bombs]).toEqual([1, 0]);

    // Clamping never increases held resources.
    const empty = { shieldCharges: 0, bombs: 0, combatStats: defaults('wpn_flame') };
    clampPilotResourcesToStats(empty);
    expect([empty.shieldCharges, empty.bombs]).toEqual([0, 0]);
  });
});

/* ------------------------------------------------------------------ */
/* Integer purity of the new content modules                           */
/* ------------------------------------------------------------------ */

describe('v0.7 Catalog — integer purity of Wave 1.1 content modules', () => {
  const FILES = [
    'src/content/weaponPlanes.ts',
    'src/content/planeHulls.ts',
    'src/content/weaponUpgrades.ts',
    'src/content/overhauls/spread.ts',
    'src/content/overhauls/flame.ts',
    'src/content/overhauls/beam.ts',
    'src/content/overhauls/seeker.ts',
    'src/content/overhauls/flamer.ts',
    'src/content/overhauls/chakram.ts',
    'src/content/systemModules.ts',
    'src/content/draftSchedule.ts',
    'src/content/doctrineKits.ts',
    'src/content/v07SimTypes.ts',
    'src/sim/state/pilotStats.ts',
    'src/sim/systems/pilotStatsMut.ts',
  ];

  it.each(FILES)('%s: zero float literals, zero raw / or **, zero Math.*', (rel) => {
    const code = readFileSync(path.join(ROOT, rel), 'utf8');
    const sf = ts.createSourceFile(rel, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const violations: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isNumericLiteral(node) && (node.text.includes('.') || /[eE]/.test(node.text))) violations.push(`float ${node.text}`);
      if (
        ts.isBinaryExpression(node) &&
        [ts.SyntaxKind.SlashToken, ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.AsteriskAsteriskToken].includes(node.operatorToken.kind)
      ) {
        violations.push(`division ${node.getText(sf)}`);
      }
      if (ts.isIdentifier(node) && node.text === 'Math') violations.push('Math');
      ts.forEachChild(node, visit);
    };
    visit(sf);
    expect(violations).toEqual([]);
  });
});

describe('content lookups clamp or refuse a bad key', () => {
  it('getWeaponTier clamps low, NaN and infinite levels to tier 1, high ones to the last tier', () => {
    for (const def of Object.values(CONTENT_REGISTRY.weapons)) {
      for (const level of [1, 0, -4, NaN, Infinity, -Infinity]) expect(getWeaponTier(def, level as WeaponLevel), `${def.id} ${level}`).toBe(def.tiers[0]);
      expect(getWeaponTier(def, 2)).toBe(def.tiers[1]);
      expect(getWeaponTier(def, 99 as WeaponLevel)).toBe(def.tiers[def.tiers.length - 1]);
    }
  });

  it('isClassicSectorId accepts exactly the 10 canonical ids', () => {
    for (let n = 1; n <= 10; n++) expect(isClassicSectorId(`classic_s${n}`), String(n)).toBe(true);
    for (const id of ['classic_s0', 'classic_s11', 'classic_s01', 'classic_', 'classic_s1 ', 'toString', 'sec_1_emerald_foothills', '']) {
      expect(isClassicSectorId(id), id).toBe(false);
    }
  });

  it('resolveSectorDef never returns an inherited member', () => {
    const fallback = CONTENT_REGISTRY.sectors.sec_1_emerald_foothills;
    for (const id of ['toString', 'constructor', 'classic_s11']) expect(resolveSectorDef(CONTENT_REGISTRY, id as CampaignSectorId), id).toBe(fallback);
    expect(resolveSectorDef(CONTENT_REGISTRY, 'sec_5_frostbound_perimeter')).toBe(CONTENT_REGISTRY.sectors.sec_5_frostbound_perimeter);
  });
});
