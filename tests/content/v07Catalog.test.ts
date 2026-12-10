/**
 * Fire Sharker v0.7 — Phase 1 Wave 1.1 Seat 1A catalog & contract verification.
 *
 * Covers the dark-launched content/contract modules (IMPLEMENTATION_PLAN_V0.7 §2–§3.1):
 *   - 5 weapon-bound aircraft (exact §2.1 integers) + render hulls (size, span, `b0` mirror symmetry,
 *     pairwise aligned silhouette IoU ≤ 0.66, raw AABB IoU ≤ 0.70, muzzle/socket parity),
 *   - 45 Overhauls (bits 0..8, 12 reachable 5-pick end builds per plane = 60),
 *   - 18 System Modules (0 weapon DPS, compile-time safety literals, chassis eligibility),
 *   - Refit schedules / par builds, 15 Doctrine Kits, `v07SimTypes` code tables,
 *   - `derivePilotStats` / `clampPilotResourcesToStats` caps across all 5 planes × all 2^18 module masks.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import type { WeaponId } from '@content/types';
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
  MAX_SYSTEM_MODULES,
  MAX_TRACTOR_RADIUS_FX,
  MIN_CAPACITOR_BONUS_BPS,
  MIN_CHARGE_RECHARGE_FLOOR_V4,
  MIN_CHARGE_RECHARGE_TICKS_V4,
  MIN_SHATTER_LOCKOUT_TICKS,
  BASE_PICKUP_COLLECT_RADIUS_FX,
  BASE_SHATTER_LOCKOUT_TICKS,
  SYSTEM_MODULE_ORDER,
  SYSTEM_MODULES,
  SYS_FLAG,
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
  capstoneCount,
  declaredBossDpsDeltaBps,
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
} from '@sim/constants';
import * as SimPilotStats from '@sim/state/pilotStats';
import {
  createDefaultPilotStatBlock,
  effectiveCapacitorRateBps,
  effectiveFocusSpeedFx,
  effectiveGrazeCapacitorRateBps,
  effectiveGrazeRadiusFx,
  effectiveKillCapacitorRateBps,
  effectiveMaxBombs,
  effectiveMaxShieldCharges,
  effectiveMinRechargeTicks,
  effectiveMoveSpeedFx,
  effectivePickupCollectRadiusFx,
  effectiveShatterLockoutTicks,
  effectiveTractorRadiusFx,
  emergencyCapacitorBonusBps,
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
    moveSpeedFx: 672,
    focusSpeedFx: 336,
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
    hitboxRadiusFx: 512,
    moveSpeedFx: 736,
    focusSpeedFx: 368,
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
    moveSpeedFx: 608,
    focusSpeedFx: 304,
    grazeRadiusFx: 4_608,
    startBombs: 1,
    maxBombs: 2,
    maxShieldCharges: 2,
    startShieldCharges: 2,
    capacitorRateBonusBps: -1_500,
    lives: 3,
    chassisRule: 'dual_aegis_hull',
    displayName: 'HG-9 Torch Bulwark',
  },
};

const ALL_WEAPONS = Object.keys(EXPECTED_PLANES) as WeaponId[];

describe('v0.7 Catalog — §2.1 weapon-bound aircraft', () => {
  it('keys exactly 5 planes 1:1 by WeaponId in canonical Flight Deck order', () => {
    expect(WEAPON_PLANE_ORDER).toEqual(['wpn_seeker', 'wpn_beam', 'wpn_spread', 'wpn_flamer', 'wpn_flame']);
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
});

/* ------------------------------------------------------------------ */
/* §2.1 Render hulls (planeHulls.ts)                                   */
/* ------------------------------------------------------------------ */

function maskAt(m: PlaneMask, i: number, j: number): boolean {
  return i >= 0 && i < m.w && j >= 0 && j < m.h && m.data[j * m.w + i] === 1;
}

/** Silhouette IoU with both masks centred on their hitbox (sprite centre), `b` shifted by `(dx, dy)` 2× px. */
function silhouetteIoU(a: PlaneMask, b: PlaneMask, dx: number, dy: number): number {
  const halfW = PLANE_MAX_SIZE_2X + 16;
  const halfH = PLANE_MAX_SIZE_2X + 16;
  let inter = 0;
  let union = 0;
  for (let y = -halfH; y < halfH; y++) {
    for (let x = -halfW; x < halfW; x++) {
      const av = maskAt(a, x + (a.w >> 1), y + (a.h >> 1));
      const bv = maskAt(b, x - dx + (b.w >> 1), y - dy + (b.h >> 1));
      if (av && bv) inter++;
      if (av || bv) union++;
    }
  }
  return inter / union;
}

/** Best (worst-case) silhouette IoU over all integer translations within ±12 2× px. */
function bestShiftIoU(a: PlaneMask, b: PlaneMask): number {
  let best = 0;
  for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) best = Math.max(best, silhouetteIoU(a, b, dx, dy));
  return best;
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
        const aligned = silhouetteIoU(masks.get(a) as PlaneMask, masks.get(b) as PlaneMask, 0, 0);
        const best = bestShiftIoU(masks.get(a) as PlaneMask, masks.get(b) as PlaneMask);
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
    expect(rows).toHaveLength(10);
    console.log(
      `[v07Catalog] plane IoU table (max aligned ${maxAligned.toFixed(3)}, best-shift ${maxBest.toFixed(3)}, aabb ${maxAabb.toFixed(3)}):\n  ${rows.join('\n  ')}`,
    );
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

  it('planeHulls.ts is never imported by src/sim/** (unhashed render SSoT)', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name) && /planeHulls/.test(readFileSync(full, 'utf8'))) offenders.push(full);
      }
    };
    walk(path.join(ROOT, 'src', 'sim'));
    expect(offenders).toEqual([]);
    expect(Object.keys(CONTENT_REGISTRY)).not.toContain('planeHulls');
  });
});

/* ------------------------------------------------------------------ */
/* §2.2 Overhauls                                                      */
/* ------------------------------------------------------------------ */

/** Pre-Refit v2 family keys (still used by the Doctrine Kit block until the kit ids move with Refit v2). */
const FAMILY_KEYS: Record<WeaponId, readonly [string, string, string]> = {
  wpn_spread: ['flak', 'buckshot', 'ricochet'],
  wpn_flame: ['napalm', 'backdraft', 'lance'],
  wpn_beam: ['rail', 'arc', 'refr'],
  wpn_seeker: ['macross', 'breach', 'salvo'],
  wpn_flamer: ['hydra', 'nova', 'dragon'],
};

/** Refit v2 Overhaul family keys in grammar order: 0 Focus, 1 Flight, 2 Role (docs/plans/refit-v2.md §6). */
const OVERHAUL_FAMILY_KEYS: Record<WeaponId, readonly [string, string, string]> = {
  wpn_spread: ['buckshot', 'slipstream', 'flak'],
  wpn_flame: ['lance', 'napalm', 'backdraft'],
  wpn_beam: ['rail', 'refr', 'arc'],
  wpn_seeker: ['guidance', 'static', 'escort'],
  wpn_flamer: ['dragon', 'hydra', 'nova'],
};
const FAMILY_KINDS = ['focus', 'flight', 'role'] as const;

/** Declared Refit v2 boss ΔDPS (bps) by weapon, ordered by bit 0..8. */
const EXPECTED_BOSS_DPS: Record<WeaponId, readonly number[]> = {
  wpn_spread: [600, 600, 1_000, 400, 500, 700, 400, 500, 700],
  wpn_flame: [600, 600, 1_000, 400, 500, 800, 500, 600, 800],
  wpn_beam: [600, 700, 900, 500, 500, 700, 400, 500, 700],
  wpn_seeker: [500, 600, 900, 500, 600, 800, 400, 500, 600],
  wpn_flamer: [600, 600, 1_000, 400, 500, 800, 500, 600, 800],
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

describe('v0.7 Catalog — §2.2 Weapon Overhauls', () => {
  const ids = Object.keys(WEAPON_UPGRADES) as WeaponUpgradeId[];

  it('defines exactly 45 cards (5 weapons × 3 families × 3 ranks) on bits 0..8', () => {
    expect(ids).toHaveLength(45);
    expect(new Set(ids).size).toBe(45);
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
        expect(def.bossDpsDeltaBps).toBe(EXPECTED_BOSS_DPS[weaponId][bit]);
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
      expect(Number.isInteger(WEAPON_UPGRADES[id].bossDpsDeltaBps)).toBe(true);
    }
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

  it('reaches exactly 12 distinct legal 5-pick end builds per plane (60 total), each ≤ 1 Capstone', () => {
    let total = 0;
    for (const weaponId of ALL_WEAPONS) {
      const builds = reachableEndBuilds(weaponId, MAX_OVERHAUL_PICKS);
      expect(builds.size, weaponId).toBe(12);
      for (const mask of builds) {
        expect(isLegalUpgradeMask(mask)).toBe(true);
        expect(upgradeCount(mask)).toBe(5);
        expect(capstoneCount(mask)).toBeLessThanOrEqual(1);
        expect(BPS_ONE + declaredBossDpsDeltaBps(weaponId, mask)).toBeLessThanOrEqual(OVERHAUL_BOSS_BUDGET_BPS);
      }
      total += builds.size;
    }
    expect(total).toBe(60);
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(14_500);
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

describe('v0.7 Catalog — §2.3 System Modules', () => {
  it('defines 18 single-rank modules with ordinals 0..17 and 5 categories', () => {
    expect(SYSTEM_MODULE_ORDER).toHaveLength(18);
    expect(Object.keys(SYSTEM_MODULES).sort()).toEqual([...SYSTEM_MODULE_ORDER].sort());
    SYSTEM_MODULE_ORDER.forEach((id, ord) => {
      expect(SYSTEM_MODULES[id].id).toBe(id);
      expect(SYSTEM_MODULES[id].ordinal).toBe(ord);
      expect(moduleMaskBit(id)).toBe(1 << ord);
      expect(id.startsWith(`sys_${SYSTEM_MODULES[id].category === 'cap_graze' ? 'cap' : SYSTEM_MODULES[id].category === 'thrusters' ? 'thruster' : SYSTEM_MODULES[id].category === 'ordnance' ? 'ord' : SYSTEM_MODULES[id].category === 'utility' ? 'util' : 'aegis'}_`)).toBe(true);
    });
    const counts: Record<string, number> = {};
    for (const id of SYSTEM_MODULE_ORDER) counts[SYSTEM_MODULES[id].category] = (counts[SYSTEM_MODULES[id].category] ?? 0) + 1;
    expect(counts).toEqual({ aegis: 4, thrusters: 3, ordnance: 4, cap_graze: 4, utility: 3 });
    expect(MAX_SYSTEM_MODULES).toBe(8);
    expect(moduleMaskOf(SYSTEM_MODULE_ORDER)).toBe((1 << 18) - 1);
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
    }
  });

  it('matches the §2.3 exact integer effects', () => {
    const m = SYSTEM_MODULES;
    expect([m.sys_aegis_cell.maxShieldChargesDelta, m.sys_aegis_cell.capacitorRateBonusBps]).toEqual([1, -1_500]);
    expect(m.sys_aegis_fast_lockout.shatterLockoutDeltaTicks).toBe(-60); // v0.9 g1: was -45
    expect(m.sys_aegis_fast_lockout.flags).toBe(SYS_FLAG.SHATTER_CLEARS_ORDNANCE);
    expect(m.sys_aegis_shield_ram.flags).toBe(SYS_FLAG.SHIELDED_RAM_BOOST);
    expect(m.sys_aegis_quick_mint.minRechargeTicksDelta).toBe(-720); // v0.9 g1: was -480
    expect(m.sys_thruster_afterburner.flags).toBe(SYS_FLAG.AFTERBURNER_DASH);
    expect(m.sys_thruster_overdrive.moveSpeedBonusBps).toBe(1_500); // v0.9 g1: was 1_000
    expect([m.sys_thruster_stabilizers.moveSpeedBonusBps, m.sys_thruster_stabilizers.flags]).toEqual([800, SYS_FLAG.CRYO_RESIST]); // v0.9 g1: was 500
    expect([m.sys_ord_bay_expansion.maxBombsDelta, m.sys_ord_bay_expansion.bombFragRateBonusBps]).toEqual([1, 3_000]); // v0.9 g1: was 1_500
    expect(m.sys_ord_napalm_barrage.flags).toBe(SYS_FLAG.BOMB_NAPALM_BARRAGE);
    expect(m.sys_ord_shrapnel_burst.flags).toBe(SYS_FLAG.BOMB_SHRAPNEL);
    expect(m.sys_ord_score_emp.flags).toBe(SYS_FLAG.BOMB_SCORE_EMP);
    expect(m.sys_cap_graze_radar.grazeRadiusBonusFx).toBe(1_536); // v0.9 g1: was 1_024
    expect(m.sys_cap_graze_siphon.grazeCapBonusBps).toBe(4_500); // v0.9 g1: was 3_000
    expect([m.sys_cap_kill_surge.killCapBonusBps, m.sys_cap_kill_surge.flags]).toEqual([4_000, SYS_FLAG.KILL_CHAIN_GRACE]); // v0.9 g1: was 2_500
    expect([m.sys_cap_emergency_bulwark.emergencyCapBonusBps, m.sys_cap_emergency_bulwark.flags]).toEqual([5_000, SYS_FLAG.EMERGENCY_BULWARK]); // v0.9 g1: was 3_500
    expect(m.sys_util_medal_tractor.tractorRadiusFx).toBe(16_384); // v0.9 g1: was 12_288 (= MAX_TRACTOR_RADIUS_FX)
    expect(m.sys_util_point_defense.flags).toBe(SYS_FLAG.POINT_DEFENSE_DRONE);
    expect([m.sys_util_ace_telemetry.pickupCollectBonusFx, m.sys_util_ace_telemetry.flags]).toEqual([2_048, SYS_FLAG.DISMANTLE_SCORE_BONUS]); // v0.9 g1: was 1_024
  });

  it('SYS_FLAG holds 11 distinct single bits, each owned by exactly one module', () => {
    const bits = Object.values(SYS_FLAG);
    expect(bits).toHaveLength(11);
    expect(new Set(bits).size).toBe(11);
    for (const b of bits) {
      expect(b & (b - 1)).toBe(0);
      expect(SYSTEM_MODULE_ORDER.filter((id) => (SYSTEM_MODULES[id].flags & b) !== 0)).toHaveLength(1);
    }
  });

  it('chassis eligibility: Wasp hides the 4 Ordnance modules, Bulwark hides Aegis Cell, others see all 18', () => {
    const hidden = (w: WeaponId): SystemModuleId[] => SYSTEM_MODULE_ORDER.filter((id) => !isModuleEligibleForPlane(id, w));
    expect(hidden('wpn_seeker')).toEqual(['sys_ord_bay_expansion', 'sys_ord_napalm_barrage', 'sys_ord_shrapnel_burst', 'sys_ord_score_emp']);
    expect(hidden('wpn_flame')).toEqual(['sys_aegis_cell']);
    expect(hidden('wpn_beam')).toEqual([]);
    expect(hidden('wpn_spread')).toEqual([]);
    expect(hidden('wpn_flamer')).toEqual([]);
  });

  it('safety caps match §2.3 / §5 and the live sim constants', () => {
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(5_000);
    expect(MAX_CAPACITOR_BONUS_BPS).toBe(SIM_MAX_CAPACITOR_BONUS_BPS);
    expect(MIN_CAPACITOR_BONUS_BPS).toBe(-1_500);
    expect(MAX_MOVE_SPEED_FX).toBe(864);
    expect(MAX_GRAZE_RADIUS_FX).toBe(6_144);
    expect(MAX_TRACTOR_RADIUS_FX).toBe(16_384);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBe(120);
    // The v0.7 sim twin of the retired `REINFORCED_CELL_LOCKOUT_FLOOR_TICKS` lives on `@sim/state/pilotStats`.
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBe(SimPilotStats.MIN_SHATTER_LOCKOUT_TICKS);
    expect(MIN_SHATTER_LOCKOUT_TICKS).toBeLessThan(BASE_SHATTER_LOCKOUT_TICKS);
    expect(MIN_CHARGE_RECHARGE_TICKS_V4).toBe(2_400);
    expect(MIN_CHARGE_RECHARGE_TICKS_V4).toBe(SIM_MIN_CHARGE_RECHARGE_TICKS_V4);
    expect(MIN_CHARGE_RECHARGE_FLOOR_V4).toBe(1_680); // v0.9 g1: was 1_920 (moves with Cryo-Cooled Cells 32 s → 28 s)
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
    expect(SimPilotStats.MIN_CHARGE_RECHARGE_FLOOR_V4).toBe(MIN_CHARGE_RECHARGE_FLOOR_V4);
    expect(SimPilotStats.MAX_SHIELD_CHARGES_V4).toBe(MAX_SHIELD_CHARGES_V4);
    expect(SimPilotStats.MAX_BOMBS_V4).toBe(MAX_BOMBS_V4);
  });
});

/* ------------------------------------------------------------------ */
/* §2.4 Refit schedules, par builds & Doctrine Kits                    */
/* ------------------------------------------------------------------ */

describe('v0.7 Catalog — §2.4 Refit schedules & par builds', () => {
  it('Core S1–S6: S1–S5 [overhaul, module] deferring crates, S6 none → 6 modals', () => {
    expect(CORE_REFIT_SCHEDULE.map((e) => e.sectorId)).toEqual(CONTENT_REGISTRY.sectorOrder);
    CORE_REFIT_SCHEDULE.forEach((e, i) => {
      expect(e.sectorIndex).toBe(i);
      if (i < 5) {
        expect(e.postBossSlots).toEqual(['overhaul', 'module']);
        expect(e.deferCrateToPostBoss).toBe(true);
        expect(e.refitTrigger).toBe('boss_defeat');
      } else {
        expect(e.postBossSlots).toEqual([]);
        expect(e.deferCrateToPostBoss).toBe(false);
      }
    });
    const modals = CORE_REFIT_SCHEDULE.filter((e) => e.postBossSlots.length > 0).length + 1; // + S6 immediate crate
    expect(modals).toBe(CORE_MAX_REFIT_MODALS);
    expect(CORE_MAX_REFIT_MODALS).toBe(6);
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
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.postBossSlots.length > 0)).toHaveLength(CLASSIC_REFIT_PAUSES);
    expect(CLASSIC_REFIT_SCHEDULE.filter((e) => e.postBossSlots[0] === 'overhaul')).toHaveLength(5);
    expect(refitScheduleFor('classic_s1')).toBe(c1);
    expect(refitScheduleFor('sec_6_sky_citadel')).toBe(CORE_REFIT_SCHEDULE[5]);
  });

  it('PAR_BUILD_BY_SECTOR, Threat 4–5 module clamp and Arcade Pure multiplier', () => {
    expect(PAR_BUILD_BY_SECTOR.map((p) => [p.parWeaponLevel, p.parOverhaulCount, p.parModuleCount])).toEqual([
      [3, 0, 0],
      [4, 1, 1],
      [5, 2, 3],
      [5, 3, 4],
      [6, 4, 6],
      [6, 5, 7],
    ]); // v0.9 g1: modules were 0, 2, 4, 5, 7, 8 (8-Module cadence: S1–S5 post-boss + S2 / S4 crates on arrival)
    for (let s = 0; s < 6; s++) {
      for (const t of [0, 1, 2, 3]) expect(effectiveParModuleCount(s, t)).toBe(PAR_BUILD_BY_SECTOR[s]?.parModuleCount);
      for (const t of [4, 5]) expect(effectiveParModuleCount(s, t)).toBe(Math.min(PAR_BUILD_BY_SECTOR[s]?.parModuleCount ?? 0, s));
    }
    expect([0, 1, 2, 3, 4, 5].map((s) => effectiveParModuleCount(s, 5))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(8_500);
  });
});

describe('v0.7 Catalog — Doctrine Kits', () => {
  it('defines 15 kits (5 planes × 3 families) keyed kit_<plane>_<family>', () => {
    expect(DOCTRINE_KIT_ORDER).toHaveLength(15);
    expect(Object.keys(DOCTRINE_KITS).sort()).toEqual([...DOCTRINE_KIT_ORDER].sort());
    for (const weaponId of ALL_WEAPONS) {
      const kits = DOCTRINE_KIT_ORDER.filter((k) => DOCTRINE_KITS[k].weaponId === weaponId);
      expect(kits.map((k) => DOCTRINE_KITS[k].familyIndex).sort()).toEqual([0, 1, 2]);
      for (const k of kits) {
        const kit = DOCTRINE_KITS[k];
        expect(k).toBe(`kit_${WEAPON_PLANES[weaponId].shortKey}_${FAMILY_KEYS[weaponId][kit.familyIndex]}`);
        expect(kit.name.length && kit.tagline.length).toBeGreaterThan(0);
      }
    }
  });

  it.each([...DOCTRINE_KIT_ORDER])('%s: legal 5-pick 1-Capstone build order + 8 chassis-legal modules', (kitId: DoctrineKitId) => {
    const kit = DOCTRINE_KITS[kitId];
    expect(kit.overhaulBitOrder).toHaveLength(5);
    expect(new Set(kit.overhaulBitOrder).size).toBe(5);
    let mask = 0;
    for (const bit of kit.overhaulBitOrder) {
      expect(bit).toBeGreaterThanOrEqual(0);
      expect(bit).toBeLessThanOrEqual(8);
      // Every pick must be the deterministic next rank offered in its family.
      const fam = Math.floor(bit / 3);
      expect(nextUpgradeInFamily(kit.weaponId, fam, mask)?.bit).toBe(bit);
      mask |= 1 << bit;
      expect(isLegalUpgradeMask(mask)).toBe(true);
    }
    expect(capstoneCount(mask)).toBe(1);
    expect(hasUpgradeBit(mask, upgradeBit(kit.familyIndex, 3))).toBe(true);
    expect(reachableEndBuilds(kit.weaponId, 5).has(mask)).toBe(true);

    expect(kit.moduleOrder).toHaveLength(MAX_SYSTEM_MODULES);
    expect(new Set(kit.moduleOrder).size).toBe(MAX_SYSTEM_MODULES);
    for (const m of kit.moduleOrder) expect(isModuleEligibleForPlane(m, kit.weaponId), `${kitId} ${m}`).toBe(true);
    if (kit.weaponId === 'wpn_seeker') expect(kit.moduleOrder.filter((m) => m.startsWith('sys_ord_'))).toEqual([]);
    if (kit.weaponId === 'wpn_flame') expect(kit.moduleOrder).not.toContain('sys_aegis_cell');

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
    expect(clamped.modules).toHaveLength(8);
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

  it('enforces every cap across all 5 planes × all 2^18 module masks (even move, exact 50% focus)', () => {
    const out = freshBlock();
    for (const id of ALL_WEAPONS) {
      const plane = WEAPON_PLANES[id];
      for (let mask = 0; mask < 1 << 18; mask++) {
        derive(out, id, mask);
        if (
          out.hitboxRadiusFx !== plane.hitboxRadiusFx ||
          (out.moveSpeedFx & 1) !== 0 ||
          out.moveSpeedFx > MAX_MOVE_SPEED_FX ||
          out.moveSpeedFx < plane.moveSpeedFx ||
          out.focusSpeedFx * 2 !== out.moveSpeedFx ||
          out.grazeRadiusFx > MAX_GRAZE_RADIUS_FX ||
          out.grazeRadiusFx < plane.grazeRadiusFx ||
          out.maxShieldCharges > MAX_SHIELD_CHARGES_V4 ||
          out.maxShieldCharges < plane.maxShieldCharges ||
          (plane.maxBombs === 0 ? out.maxBombs !== 0 : out.maxBombs > Math.min(plane.maxBombs + 1, MAX_BOMBS_V4)) ||
          out.capacitorRateBonusBps > MAX_CAPACITOR_BONUS_BPS ||
          out.capacitorRateBonusBps < MIN_CAPACITOR_BONUS_BPS ||
          out.shatterLockoutTicks < MIN_SHATTER_LOCKOUT_TICKS ||
          out.minRechargeTicks < MIN_CHARGE_RECHARGE_FLOOR_V4 ||
          out.tractorRadiusFx > MAX_TRACTOR_RADIUS_FX
        ) {
          throw new Error(`${id} mask=${mask.toString(2)} violates caps: ${JSON.stringify(out)}`);
        }
      }
    }
  });

  it('pins §2.3 worked examples (Bulwark + Vector = 698/349, Wasp bomb lock, Bulwark dual shield, cap ceilings)', () => {
    const b = (m: readonly SystemModuleId[]): number => moduleMaskOf(m);
    const out = freshBlock();

    derive(out, 'wpn_flame', b(['sys_thruster_overdrive']));
    expect([out.moveSpeedFx, out.focusSpeedFx]).toEqual([698, 349]); // v0.9 g1 (+15%): was 668 / 334
    expect(out.maxShieldCharges).toBe(2);
    expect(out.capacitorRateBonusBps).toBe(-1_500);

    derive(out, 'wpn_spread', b(['sys_thruster_overdrive', 'sys_thruster_stabilizers']));
    expect([out.moveSpeedFx, out.focusSpeedFx]).toEqual([864, 432]); // v0.9 g1 (+23% → 864 cap): was 846 / 423
    expect(hasSystemFlag({ combatStats: out, moduleMask: 0 }, SYS_FLAG.CRYO_RESIST)).toBe(true);

    derive(out, 'wpn_seeker', b(['sys_ord_bay_expansion', 'sys_ord_napalm_barrage', 'sys_cap_graze_radar']));
    expect(out.maxBombs).toBe(0);
    expect(out.bombFragRateBonusBps).toBe(0);
    expect(out.grazeRadiusFx).toBe(6_144);

    derive(out, 'wpn_flamer', b(['sys_ord_bay_expansion']));
    expect(out.maxBombs).toBe(4);
    derive(out, 'wpn_beam', b(['sys_ord_bay_expansion']));
    expect(out.maxBombs).toBe(3);

    derive(out, 'wpn_spread', b(['sys_aegis_cell']));
    expect([out.maxShieldCharges, out.capacitorRateBonusBps]).toEqual([2, -1_500]);
    derive(out, 'wpn_flame', b(['sys_aegis_cell']));
    expect([out.maxShieldCharges, out.capacitorRateBonusBps]).toEqual([2, -1_500]);

    derive(out, 'wpn_beam', b(['sys_aegis_fast_lockout', 'sys_aegis_quick_mint', 'sys_util_medal_tractor', 'sys_util_ace_telemetry']));
    expect([out.shatterLockoutTicks, out.minRechargeTicks, out.tractorRadiusFx, out.pickupCollectRadiusFx]).toEqual([
      120, 1_680, 16_384, 5_120, // v0.9 g1: was 135, 1_920, 12_288, 4_096
    ]);

    derive(out, 'wpn_beam', b(['sys_cap_graze_siphon', 'sys_cap_kill_surge', 'sys_cap_emergency_bulwark']));
    const view = { combatStats: out, moduleMask: b(['sys_cap_graze_siphon', 'sys_cap_kill_surge', 'sys_cap_emergency_bulwark']) };
    expect(effectiveCapacitorRateBps(view)).toBe(12_500);
    expect(effectiveGrazeCapacitorRateBps(view)).toBe(15_000);
    expect(effectiveKillCapacitorRateBps(view)).toBe(15_000);
    expect(emergencyCapacitorBonusBps(view, 1)).toBe(5_000); // v0.9 g1: was 3_500
    expect(emergencyCapacitorBonusBps(view, 2)).toBe(0);
    expect(hasSystemModule(view, 'sys_cap_kill_surge', TABLES)).toBe(true);
    expect(hasSystemModule(view, 'sys_aegis_cell', TABLES)).toBe(false);
    expect(hasSystemFlag(view, SYS_FLAG.KILL_CHAIN_GRACE)).toBe(true);
    expect(hasSystemFlag(view, SYS_FLAG.EMERGENCY_BULWARK)).toBe(true);
    expect(hasSystemFlag(view, SYS_FLAG.AFTERBURNER_DASH)).toBe(false);
  });

  it('read-only accessors mirror the stat block', () => {
    for (const id of ALL_WEAPONS) {
      const mask = moduleMaskOf(SYSTEM_MODULE_ORDER.filter((m) => isModuleEligibleForPlane(m, id)).slice(0, 8));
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

    // Shrike with Aegis Cell holding 2 charges swaps the Cell out → clamps to 1.
    const shrike = {
      shieldCharges: 2,
      bombs: 3,
      chargeMintCooldownTicks: 777,
      capacitorLockoutTicks: 55,
      combatStats: derive(freshBlock(), 'wpn_spread', b(['sys_aegis_cell', 'sys_ord_bay_expansion'])),
    };
    derive(shrike.combatStats, 'wpn_spread', b(['sys_thruster_overdrive']));
    clampPilotResourcesToStats(shrike);
    expect([shrike.shieldCharges, shrike.bombs]).toEqual([1, 2]);
    expect([shrike.chargeMintCooldownTicks, shrike.capacitorLockoutTicks]).toEqual([777, 55]);

    // Fire Shark with Ordnance Rack holding 4 bombs swaps the Rack out → 3.
    const shark = { shieldCharges: 0, bombs: 4, combatStats: derive(freshBlock(), 'wpn_flamer', b(['sys_ord_bay_expansion'])) };
    derive(shark.combatStats, 'wpn_flamer', 0);
    clampPilotResourcesToStats(shark);
    expect([shark.shieldCharges, shark.bombs]).toEqual([0, 3]);

    // Bulwark keeps both native charges through any SWAP; never refills.
    const bulwark = { shieldCharges: 2, bombs: 1, combatStats: defaults('wpn_flame') };
    derive(bulwark.combatStats, 'wpn_flame', b(['sys_util_point_defense']));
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
