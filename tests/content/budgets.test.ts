/**
 * Fire Sharker v0.7 — Vertical Power Budget Gate (Wave 3.2B migration of the v0.1b-G1 / v0.6 W1 gates:
 * zero airframes, zero substep pips, zero Pom / Salvage / Hades / Retrofit / Evolution assertions).
 *
 * Every DPS figure below is SIM-DELIVERED: a headless `stepWorld` fixture spawns a stationary high-HP
 * target directly ahead of P1 (point-blank 36 px / long-range 260 px), fires for 600 ticks (10 s), drains
 * the in-flight projectiles and measures the SubHp actually removed from the target.
 *
 *   1. `EXPECTED_V06_DPS`: all 5 weapons define 6 tiers (`MAX_WEAPON_LEVEL = 6`), `600 % cooldownTicks === 0`,
 *      and deliver the byte-identical v0.6 Lv 1–6 emitted DPS tables (analytic == sim-delivered).
 *   2. All 25 tier jumps (Lv N → N+1; v0.7 has no substep pips) are >= +15% in BOTH Unfocused and Precision Dodge.
 *   3. Shark Plasma Torch (`wpn_flame`) per-tier hard range caps (170 → 260 px) with 0 DPS beyond the cap;
 *      Spread long-range falloff; Beam 0% falloff.
 *   4. Flattened Spread: outer/center emitter ratio >= 0.90 at every tier, full-screen fan <= 162 Ang.
 *   5. Emerald Prism Beam (`wpn_beam`): 20 volleys/s cadence with a per-lane in-flight pitch inside the baked
 *      50 px segment height (>= 90% column continuity at rest and at max downward plane speed) and a Lv 6
 *      volley sprite width of exactly 38 px (<= 38 px).
 *   6. Five weapon-bound planes resolve cleanly on `combatStats` (hitbox / even speed / exact 50% Focus /
 *      graze / bombs / shields / Capacitor rate / lives) and every chassis rule is live.
 */
import { describe, expect, it } from 'vitest';
import { ENEMIES, ORDNANCE } from '@content/enemies';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import type { ContentRegistry, OrdnanceKind, SectorDef, WeaponId, WeaponLevel } from '@content/types';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import {
  BPS_ONE,
  CAPACITOR_TRICKLE_PER_TICK,
  MAX_WEAPON_LEVEL,
  SHARK_FIRE_MAX_EDGE_FX,
  TICK_HZ,
} from '@sim/constants';
import { divTrunc, fxFromInt, scaleBps } from '@sim/math/fixed';
import { stepWorld } from '@sim/step';
import { allocEnemy, allocEnemyBullet, type EnemySlot } from '@sim/state/pools';
import {
  effectiveCapacitorRateBps,
  effectiveFocusSpeedFx,
  effectiveGrazeRadiusFx,
  effectiveMaxBombs,
  effectiveMaxShieldCharges,
  effectiveMoveSpeedFx,
  pilotHitboxRadiusFx,
} from '@sim/state/pilotStats';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { NO_BAY_BOMB_CAPACITOR, NO_BAY_BOMB_SCORE, spawnPickup } from '@sim/systems/economy';
import { createV07WorldInit } from '../sim/bots/campaignBots';

/* ------------------------------------------------------------------ */
/* Fixture                                                             */
/* ------------------------------------------------------------------ */

const WINDOW_TICKS = 600; // 10 s @ 60 Hz
/** Point-blank distance (36 px) where every Spread/Flame/Beam emitter lands on a 16 px target. */
const PB_PX = 36;
/** Long-range distance (260 px): catches all Beam lanes and Spread center + inner pair. */
const LONG_PX = 260;
/** Breach Flak Lv 4 near-edge (142 px): inside the 154 px Lv 4 hard cap (80% edge falloff). */
const FLAME_NEAR_EDGE_PX = 142;
/** Strictly beyond Breach Flak's 180 px Lv 6 hard cap + 16 px target radius (212 - 16 = 196 > 180 px). */
const FLAME_BEYOND_CAP_PX = 212;
/** HG-9 Iron Bastion per-tier hard range caps (px): grows 115 -> 128 -> 141 -> 154 -> 167 -> 180 px (exact 50% screen). */
const FLAME_TIER_CAPS_PX: readonly [number, number, number, number, number, number] = [115, 128, 141, 154, 167, 180];
/** 16 px target radius: catches all emitters at PB_PX (36 px), center + inner pair for Spread at LONG_PX (260 px). */
const TARGET_R_PX = 16;
const TARGET_HP_SUB = 2_000_000_000;
const DRAIN_MAX_TICKS = 400;

const ALL_6_WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];
const ALL_6_LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];

/** Sector 1 with every scripted spawn removed so only the fixture target exists. */
const QUIET_SECTOR_1: SectorDef = {
  id: 'sec_1_emerald_foothills',
  index: 0,
  actIndex: 1,
  trackId: 'bgm_sector1',
  bossTrackId: 'bgm_boss1',
  techTier: 1,
  bossId: null,
  clearNoHitBonusScore: 0,
  clearXpReward: 0,
  segments: [{ kind: 'fixed_set_piece', index: 0, durationTicks: 1_000_000, scrollSpeedFx: 0, events: [] }],
};

const QUIET_REGISTRY: ContentRegistry = {
  ...CONTENT_REGISTRY,
  sectors: { ...CONTENT_REGISTRY.sectors, sec_1_emerald_foothills: QUIET_SECTOR_1 },
};

function makeSoloWorld(opts: { readonly weaponId: WeaponId; readonly level: WeaponLevel; readonly seed?: number }): WorldState {
  const init = createV07WorldInit({
    seed: opts.seed ?? 1,
    sectorId: 'sec_1_emerald_foothills',
    registry: QUIET_REGISTRY,
    weapons: [opts.weaponId, null],
    startWeaponLevel: opts.level,
  });
  return createWorldState(init);
}
/** Stationary (zero-velocity `straight` path), attack-less, high-HP target directly ahead of P1. */
function spawnStationaryTarget(world: WorldState, distancePx: number, radiusPx: number = TARGET_R_PX): EnemySlot {
  const p1 = world.players[0];
  const index = allocEnemy(world);
  const target = world.pools.enemies[index] as EnemySlot;
  target.enemyId = null;
  target.layer = 'ground';
  target.path = 'straight';
  target.x = p1.x;
  target.y = p1.y - fxFromInt(distancePx);
  target.spawnX = target.x;
  target.spawnY = target.y;
  target.hpSub = TARGET_HP_SUB;
  target.maxHpSub = TARGET_HP_SUB;
  target.radiusFx = fxFromInt(radiusPx);
  target.attackTimers.length = 0;
  return target;
}

function anyActiveShot(world: WorldState): boolean {
  for (const s of world.pools.playerShots) if (s.active) return true;
  return false;
}

/**
 * Point-blank (36 px) target radius that lets EVERY emitter lane of a weapon land on the target, so the
 * fixture measures exactly what the content emits (`EXPECTED_V06_DPS`). INPUT_BIT.FOCUS is the Precision
 * Dodge hold (zero weapon effect), so wide parallel lanes (Beam outer prisms at +/-25 px) and the Flamer's
 * sweeping flanks are measured against a convergence target wide enough to catch them. Spread / Flame
 * converge on the 16 px target; the Seeker's +/-40-53 deg micro fan needs a catch-all disc at 110 px so
 * every missile lands on its spawn tick (homing delivery quality is characterized in its own test below).
 */
const CONVERGENCE_RADIUS_PX: Readonly<Record<WeaponId, number>> = {
  wpn_spread: TARGET_R_PX,
  wpn_flame: TARGET_R_PX,
  wpn_beam: 32,
  wpn_seeker: 160,
  wpn_flamer: 80,
  wpn_chakram: 80,
};
/** Seeker flight distance: outside the launch-coast arc so the fixture exercises live missiles, not muzzle contact. */
const SEEKER_PX = 110;

/** Sim-delivered SubHp removed from a stationary target over the 600-tick window plus the in-flight drain. */
function measureDps(opts: {
  readonly weaponId: WeaponId;
  readonly level: WeaponLevel;
  readonly distancePx?: number;
  readonly radiusPx?: number;
  readonly focus?: boolean;
  readonly seed?: number;
}): number {
  const world = makeSoloWorld({ weaponId: opts.weaponId, level: opts.level, seed: opts.seed ?? 1 });
  const target = spawnStationaryTarget(world, opts.distancePx ?? PB_PX, opts.radiusPx ?? TARGET_R_PX);
  const hp0 = target.hpSub;
  // INPUT_BIT.FOCUS is Precision Dodge only (zero weapon narrowing): FOCUS and UNFOC deliver identical volleys.
  const inputMask = INPUT_BIT.FIRE | (opts.focus ? INPUT_BIT.FOCUS : 0);
  for (let t = 0; t < WINDOW_TICKS; t++) stepWorld(world, inputMask, 0, QUIET_REGISTRY);
  for (let t = 0; t < DRAIN_MAX_TICKS; t++) {
    if (!anyActiveShot(world)) break;
    stepWorld(world, 0, 0, QUIET_REGISTRY);
  }
  expect(target.hpSub).toBeGreaterThan(0);
  return hp0 - target.hpSub;
}

const sampleCache = new Map<string, number>();
function baseSample(weaponId: WeaponId, level: WeaponLevel, distancePx: number = PB_PX, radiusPx: number = TARGET_R_PX): number {
  const key = `base:${weaponId}:${level}:${distancePx}:${radiusPx}`;
  const hit = sampleCache.get(key);
  if (hit !== undefined) return hit;
  const value = measureDps({ weaponId, level, distancePx, radiusPx });
  sampleCache.set(key, value);
  return value;
}

/** HP/s (100 SubHp = 1 HP) delivered over the window. */
function dps(removedSub: number): number {
  return (removedSub * TICK_HZ) / WINDOW_TICKS / 100;
}

/** Analytic direct (emitter) damage over the window: Σ scaleBps(damage, dmgBps) × volleys. */
function analyticDirectSub(weaponId: WeaponId, level: WeaponLevel, dmgBps: number): number {
  const tier = CONTENT_REGISTRY.weapons[weaponId].tiers[level - 1]!;
  const volleys = divTrunc(WINDOW_TICKS, tier.cooldownTicks);
  let perVolley = 0;
  for (const emitter of tier.emitters) perVolley += scaleBps(emitter.damageSub, dmgBps) * emitter.count;
  return perVolley * volleys;
}

/* ------------------------------------------------------------------ */
/* Sim-delivered DPS at every tier                                     */
/* ------------------------------------------------------------------ */

describe('v0.7 Budget Gate — sim-delivered DPS at every tier', () => {
  it('Lv 4 wpn_beam delivers exactly 605.00 DPS (60_500 SubHp/s) at 36 px and 260 px (no falloff)', () => {
    for (const distancePx of [PB_PX, LONG_PX]) {
      const removedSub = measureDps({ weaponId: 'wpn_beam', level: 4, distancePx, radiusPx: 32 });
      expect(removedSub).toBe(605_000);
      expect((removedSub * TICK_HZ) / WINDOW_TICKS).toBe(60_500);
      expect(dps(removedSub)).toBe(605);
    }
  });

  it('wpn_flame Lv 4 delivers 972.00 close DPS, positive falloff DPS near its 154 px cap, and 0 DPS beyond cap (Lv 6 cap = 180 px)', () => {
    expect(CONTENT_REGISTRY.weapons.wpn_flame.hardRangeCapFx).toBe(SHARK_FIRE_MAX_EDGE_FX);
    expect(SHARK_FIRE_MAX_EDGE_FX).toBe(180 * 256);
    const inRange = measureDps({ weaponId: 'wpn_flame', level: 4, distancePx: PB_PX });
    expect(inRange).toBe(972_000);
    expect(dps(inRange)).toBe(972);
    const nearEdge = measureDps({ weaponId: 'wpn_flame', level: 4, distancePx: FLAME_NEAR_EDGE_PX });
    expect(nearEdge).toBeGreaterThan(100_000);
    expect(nearEdge).toBeLessThan(inRange);
    const beyond = measureDps({ weaponId: 'wpn_flame', level: 4, distancePx: FLAME_BEYOND_CAP_PX });
    expect(beyond).toBe(0);
    expect(dps(beyond)).toBe(0);
  });

  it('wpn_flame: 300 / 480 / 708 / 972 / 1,332 / 1,755 close DPS at Lv 1..6 with tier-growing hard caps 115 -> 180 px (0 DPS past every cap)', () => {
    const expected = [300_000, 480_000, 708_000, 972_000, 1_332_000, 1_755_000] as const;
    for (const level of ALL_6_LEVELS) {
      const capPx = FLAME_TIER_CAPS_PX[level - 1]!;
      expect(CONTENT_REGISTRY.weapons.wpn_flame.tiers[level - 1]!.hardRangeCapFx).toBe(capPx * 256);
      const inRange = baseSample('wpn_flame', level);
      expect(inRange, `wpn_flame Lv${level}`).toBe(expected[level - 1]);
      const nearEdge = baseSample('wpn_flame', level, capPx - 12);
      expect(nearEdge, `wpn_flame Lv${level} @${capPx - 12}px`).toBeGreaterThan(0);
      const beyond = baseSample('wpn_flame', level, capPx + 32);
      expect(beyond, `wpn_flame Lv${level} @${capPx + 32}px`).toBe(0);
    }
  });

  it('wpn_beam: 193.6 / 308 / 440 / 605 / 825 / 1,078.2 DPS at Lv 1..6, identical at point-blank and long range (0% falloff)', () => {
    for (const level of ALL_6_LEVELS) {
      const pb = baseSample('wpn_beam', level, PB_PX, 32);
      const long = baseSample('wpn_beam', level, LONG_PX, 32);
      expect(pb, `wpn_beam Lv${level} point-blank`).toBe(long);
      expect(pb, `wpn_beam Lv${level} analytic`).toBe(analyticDirectSub('wpn_beam', level, BPS_ONE));
    }
  });

  it('wpn_spread: exact point-blank DPS at every tier with strictly positive long-range falloff (never zero, always < point-blank)', () => {
    for (const level of ALL_6_LEVELS) {
      const pb = baseSample('wpn_spread', level);
      expect(pb, `wpn_spread Lv${level} PB analytic`).toBe(analyticDirectSub('wpn_spread', level, BPS_ONE));
      const long = baseSample('wpn_spread', level, LONG_PX);
      expect(long, `wpn_spread Lv${level} long > 0`).toBeGreaterThan(0);
      expect(long, `wpn_spread Lv${level} long < PB`).toBeLessThan(pb);
    }
  });
});

/* ------------------------------------------------------------------ */
/* v0.7 W1 Exit Gate — 5 Weapons Lv 1->6, Tier Jumps & Emitted DPS     */
/* ------------------------------------------------------------------ */

/**
 * `EXPECTED_V06_DPS` (HP/s) is frozen byte-identical from the v0.6 gate (IMPLEMENTATION_PLAN_V0.7 §5.2):
 * `tests/sim/helpers/ttkEnvelope.ts` carries the same table for the analytic TTK envelope.
 */
const EXPECTED_V06_DPS: Readonly<Record<WeaponId, readonly [number, number, number, number, number, number]>> = {
  // balance-v5: Lancer ×1.10 (176 / 280 / 400 / 550 / 750 / 980 before).
  wpn_beam: [193.6, 308, 440, 605, 825, 1_078.2],
  wpn_flame: [300, 480, 708, 972, 1_332, 1_755],
  // v0.9 f1: Shrike Lv 2 centre 680 -> 700 so Lv 2 never lands less than Lv 1 on one target; outer pair 620 -> 630
  // keeps the >= 0.90 outer/centre ratio (322 -> 326).
  // balance-v5: Shrike ×1.15 (200 / 326 / 492 / 670.8 / 942.75 / 1_236.75 before).
  wpn_spread: [230.1, 375.1, 565.92, 771.6, 1_084.5, 1_422.6],
  wpn_seeker: [240, 384, 540, 720, 930, 1_200],
  // v0.9 c1: Fire Shark Lv 3–6 +10% (440 / 600 / 804 / 1_080 -> 484 / 660 / 884 / 1_188) pays for the centre the
  // wide flames took (agents/graphics-review/v09/c1/REPORT.md); Lv 1–2 and the other four planes are unchanged.
  // balance-v5: Fire Shark ×1.15 (190 / 300 / 484 / 660 / 884 / 1_188 before).
  wpn_flamer: [218.8, 345.2, 556.8, 758.8, 1_016.8, 1_366],
  wpn_chakram: [180, 280, 414, 576, 780, 1_056],
};

describe('v0.7 W1 Exit Gate — 6 Weapons Lv 1->6, Tier Jumps & Emitted DPS', () => {
  /** Emitted (content) HP/s = Σ(damageSub × count) × (60 / cooldownTicks) / 100 at every tier. */
  it('all 6 weapons define 6 tiers (MAX_WEAPON_LEVEL = 6), satisfy 600 % cooldownTicks === 0, and deliver exact emitted DPS', () => {
    expect(MAX_WEAPON_LEVEL).toBe(6);
    for (const weaponId of ALL_6_WEAPON_IDS) {
      const def = CONTENT_REGISTRY.weapons[weaponId];
      expect(def.tiers).toHaveLength(6);
      for (const level of ALL_6_LEVELS) {
        const tier = def.tiers[level - 1]!;
        expect(tier.level).toBe(level);
        expect(WINDOW_TICKS % tier.cooldownTicks, `${weaponId} Lv${level} cd=${tier.cooldownTicks}`).toBe(0);
        // Analytic emitted DPS from content equals the frozen table exactly.
        expect(dps(analyticDirectSub(weaponId, level, BPS_ONE)), `${weaponId} Lv${level} analytic emitted`).toBe(EXPECTED_V06_DPS[weaponId][level - 1]);
        // Sim-delivered: every lane lands on the convergence target (Wing-Pods fly ~110 px before contact).
        // For Kinetic Chakram (`wpn_chakram`), stationary sustained catching ramps Kinetic Tempo to 5/5 (+35% dmg, +15% rate)
        // so sustained catch DPS outperforms every other plane, while cold 0-Tempo equals EXPECTED_V06_DPS (verified in chakram.test.ts).
        const distPx = weaponId === 'wpn_seeker' ? SEEKER_PX : PB_PX;
        const removedSub = baseSample(weaponId, level, distPx, CONVERGENCE_RADIUS_PX[weaponId]);
        const expectedSub = EXPECTED_V06_DPS[weaponId][level - 1]! * 1_000;
        if (weaponId === 'wpn_chakram') {
          const maxFullScreenDps = Math.max(
            ...ALL_6_WEAPON_IDS.filter((id) => id !== 'wpn_chakram' && id !== 'wpn_flame').map((id) => EXPECTED_V06_DPS[id][level - 1]!),
          );
          expect(dps(removedSub), `wpn_chakram Lv${level} sustained-catch outperforms full-screen roster`).toBeGreaterThan(maxFullScreenDps);
          expect(dps(removedSub), `wpn_chakram Lv${level} sustained-catch <= 1.60x cold`).toBeLessThanOrEqual(
            EXPECTED_V06_DPS.wpn_chakram[level - 1]! * 1.6,
          );
        } else {
          expect(removedSub, `${weaponId} Lv${level} emitted`).toBe(expectedSub);
        }
      }
    }
  });

  it('ALL 30 tier jumps (Lv N -> N+1, zero substep pips) pass >= +15% in BOTH Unfocused and Precision Dodge (FOCUS) modes', () => {
    for (const focus of [false, true] as const) {
      for (const weaponId of ALL_6_WEAPON_IDS) {
        const distPx = weaponId === 'wpn_seeker' ? SEEKER_PX : PB_PX;
        for (let level = 1 as WeaponLevel; level < 6; level = (level + 1) as WeaponLevel) {
          const current = focus
            ? measureDps({ weaponId, level, distancePx: distPx, radiusPx: CONVERGENCE_RADIUS_PX[weaponId], focus })
            : baseSample(weaponId, level, distPx, CONVERGENCE_RADIUS_PX[weaponId]);
          const next = focus
            ? measureDps({ weaponId, level: (level + 1) as WeaponLevel, distancePx: distPx, radiusPx: CONVERGENCE_RADIUS_PX[weaponId], focus })
            : baseSample(weaponId, (level + 1) as WeaponLevel, distPx, CONVERGENCE_RADIUS_PX[weaponId]);
          const jumpRatio = (next - current) / current;
          expect(
            jumpRatio,
            `${weaponId} [${focus ? 'FOCUS' : 'UNFOC'}] Lv${level} -> Lv${level + 1} (${(jumpRatio * 100).toFixed(1)}%)`,
          ).toBeGreaterThanOrEqual(0.15);
        }
      }
    }
  });

  it('Precision Dodge (INPUT_BIT.FOCUS) delivers identical stationary DPS to Unfocused at every tier (D-023)', () => {
    for (const weaponId of ALL_6_WEAPON_IDS) {
      const distPx = weaponId === 'wpn_seeker' ? SEEKER_PX : PB_PX;
      for (const level of [1, 3, 6] as const) {
        const focused = measureDps({ weaponId, level, distancePx: distPx, radiusPx: CONVERGENCE_RADIUS_PX[weaponId], focus: true });
        expect(focused, `${weaponId} Lv${level} FOCUS`).toBe(baseSample(weaponId, level, distPx, CONVERGENCE_RADIUS_PX[weaponId]));
      }
    }
  });

  it('Volt Wing-Pods (wpn_seeker) delivers 100% of its emitted DPS to a 16 px target at 110 px at every tier (zero passive homing)', () => {
    for (const level of ALL_6_LEVELS) {
      const delivered = dps(measureDps({ weaponId: 'wpn_seeker', level, distancePx: SEEKER_PX, radiusPx: TARGET_R_PX }));
      expect(delivered, `wpn_seeker Lv${level} straight-line delivery`).toBe(EXPECTED_V06_DPS.wpn_seeker[level - 1]);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Flattened Spread                                                    */
/* ------------------------------------------------------------------ */

describe('v0.7 Budget Gate — flattened wpn_spread outer/center >= 0.90', () => {
  it('outer/center ratios are 0.929 / 0.901 / 0.908 / 0.906 / 0.904 / 0.904 (>= 0.90) with a full-screen fan <= 162 Ang', () => {
    const expectedRatio = [0.929, 0.901, 0.908, 0.906, 0.904, 0.904] as const; // v0.9 f1: Lv 2 0.912 -> 0.900 (700 / 630); balance-v5 ×1.15 rounding
    const tiers = CONTENT_REGISTRY.weapons.wpn_spread.tiers;
    expect(tiers).toHaveLength(6);
    for (const tier of tiers) {
      const damages = tier.emitters.map((em) => em.damageSub);
      expect(tier.emitters.length, `Lv ${tier.level} lanes`).toBeGreaterThanOrEqual(2);
      const ratio = Math.min(...damages) / Math.max(...damages);
      expect(ratio, `Lv ${tier.level} min/max`).toBeGreaterThanOrEqual(0.9);
      expect(Math.round(ratio * 1_000) / 1_000, `Lv ${tier.level} ratio`).toBe(expectedRatio[tier.level - 1]);
      // Symmetric fan around the center lane (offsetXFx pairs), outer half-angle <= 162 Ang (full-screen).
      const offsets = tier.emitters.map((em) => em.offsetXFx ?? 0).sort((a, b) => a - b);
      for (let i = 0; i < offsets.length; i++) expect(offsets[i]! + offsets[offsets.length - 1 - i]!, `Lv ${tier.level} lane ${i} mirror`).toBe(0);
      const outer = Math.max(...tier.emitters.map((em) => em.spreadAng));
      expect(outer, `Lv ${tier.level} outer spreadAng`).toBeLessThanOrEqual(162);
      expect(outer).toBeGreaterThan(0);
    }
    // Outer chevron half-angle: `wu_spread_ricochet_2` Wide Sweep darts scale off `outer.spreadAng`.
    // v0.9 c1: Lv1 chevrons 44 -> 34 Ang (owner call, e1 `t1`: all 3 pellets land on one target at 120 px).
    expect(tiers[0]!.emitters[1]!.spreadAng).toBe(34);
  });
});

/* ------------------------------------------------------------------ */
/* Emerald Prism Beam: continuity & width                              */
/* ------------------------------------------------------------------ */

/** Baked `shot_beam_*` segment height: 100 native px = 50 logical px (`bakery/weapons.ts`), pinned by `tests/render/bakeryWeaponsFx.test.ts`. */
const BEAM_SEGMENT_HEIGHT_PX = 50;
/** Baked per-tier core sprite widths (logical px): `shot_beam_lv1..6` = 12 / 14 / 24 / 28 / 34 / 40 native px. */
const BEAM_CORE_SPRITE_WIDTH_PX: readonly [number, number, number, number, number, number] = [6, 7, 12, 14, 17, 20];
/** Baked flank sprite widths (logical px): inner rail `shot_beam_wing_hi` = 10 native px, outer wing `shot_beam_wing` = 8 native px. */
const BEAM_INNER_RAIL_WIDTH_PX = 5;
const BEAM_OUTER_WING_WIDTH_PX = 4;
/** Baked Lv 6 volley width budget: 20 px core + 2×5 px inner rails + 2×4 px outer wings. */
const BEAM_MAX_VOLLEY_WIDTH_PX = 38;

/** Largest in-flight gap (Fx) between consecutive Lv 6 core-lane beam segments at steady state. */
function beamCoreLanePitchFx(holdDown: boolean): number {
  const world = makeSoloWorld({ weaponId: 'wpn_beam', level: 6 });
  const p = world.players[0];
  p.y = p.prevY = fxFromInt(160); // mid-screen so a 30-tick downward hold never reaches the bottom clamp
  let worstGapFx = 0;
  for (let t = 0; t < 30; t++) {
    stepWorld(world, INPUT_BIT.FIRE | (holdDown ? INPUT_BIT.DOWN : 0), 0, QUIET_REGISTRY);
    if (t < 12) continue; // steady state: the core lane is populated from the muzzle upward
    const laneY: number[] = [];
    for (const s of world.pools.playerShots) {
      if (s.active && s.shotClass === 1 && s.vx === 0 && s.weaponId === 'wpn_beam') laneY.push(s.y);
    }
    laneY.sort((a, b) => b - a);
    for (let i = 1; i < laneY.length; i++) worstGapFx = Math.max(worstGapFx, laneY[i - 1]! - laneY[i]!);
  }
  return worstGapFx;
}

describe('v0.7 Budget Gate — Emerald Prism Beam continuity >= 90% & width <= 38 px', () => {
  it('escalates 1 -> 2 -> 3 -> 3 -> 5 -> 5 symmetric lanes at 14 px/t on a 3-tick cadence (20 volleys/s) with per-class rail diameters', () => {
    const tiers = CONTENT_REGISTRY.weapons.wpn_beam.tiers;
    const laneCounts = [1, 2, 3, 3, 5, 5] as const;
    const coreRadiusFx = [1024, 1152, 1536, 1792, 2048, 2304] as const;
    const innerRadiusFx = [0, 0, 640, 768, 768, 768] as const;
    const outerRadiusFx = [0, 0, 0, 0, 640, 640] as const;
    for (const level of ALL_6_LEVELS) {
      const tier = tiers[level - 1]!;
      expect(tier.cooldownTicks, `Lv${level} cadence`).toBe(3);
      expect(tier.emitters, `Lv${level} lanes`).toHaveLength(laneCounts[level - 1]!);
      expect(tier.emitters.every((em) => em.speedFx === 3584), `Lv${level} 14 px/t`).toBe(true);
      expect(tier.emitters.every((em) => em.spreadAng === 0), `Lv${level} parallel lanes`).toBe(true);
      const offsets = tier.emitters.map((em) => em.offsetXFx ?? 0).sort((a, b) => a - b);
      for (let i = 0; i < offsets.length; i++) expect(offsets[i]! + offsets[offsets.length - 1 - i]!, `Lv${level} lane ${i} mirror`).toBe(0);
      const byClass = (shotClass: number) => tier.emitters.filter((em) => em.shotClass === shotClass);
      expect(byClass(1).every((em) => em.hitboxRadiusFx === coreRadiusFx[level - 1]), `Lv${level} core radius`).toBe(true);
      expect(byClass(2).map((em) => em.hitboxRadiusFx)).toEqual(byClass(2).map(() => innerRadiusFx[level - 1]));
      expect(byClass(3).map((em) => em.hitboxRadiusFx)).toEqual(byClass(3).map(() => outerRadiusFx[level - 1]));
    }
  });

  it('Lv 6 volley sprite width is exactly 38 px (core 20 + 2×5 inner rails + 2×4 outer wings) and every tier stays <= 38 px', () => {
    const tiers = CONTENT_REGISTRY.weapons.wpn_beam.tiers;
    const widths = tiers.map((tier, i) => {
      const cores = tier.emitters.filter((em) => em.shotClass === 1).length;
      const inners = tier.emitters.filter((em) => em.shotClass === 2).length;
      const outers = tier.emitters.filter((em) => em.shotClass === 3).length;
      return cores * BEAM_CORE_SPRITE_WIDTH_PX[i]! + inners * BEAM_INNER_RAIL_WIDTH_PX + outers * BEAM_OUTER_WING_WIDTH_PX;
    });
    for (const [i, width] of widths.entries()) expect(width, `Lv${i + 1} volley width`).toBeLessThanOrEqual(BEAM_MAX_VOLLEY_WIDTH_PX);
    expect(widths).toEqual([6, 14, 22, 24, 35, 38]);
    expect(widths[5]).toBe(BEAM_MAX_VOLLEY_WIDTH_PX);
  });

  it('per-lane in-flight pitch stays inside the baked 50 px segment at rest (42 px) and at max downward plane speed (<= 50 px): >= 90% column continuity', () => {
    const beam = CONTENT_REGISTRY.weapons.wpn_beam.tiers[5]!;
    const speedFx = beam.emitters[0]!.speedFx;
    const cadenceTicks = beam.cooldownTicks;
    const moveSpeedFx = WEAPON_PLANES.wpn_beam.moveSpeedFx;
    const restPitchFx = beamCoreLanePitchFx(false);
    const movingPitchFx = beamCoreLanePitchFx(true);
    expect(restPitchFx, 'rest pitch = speed × cadence').toBe(speedFx * cadenceTicks);
    expect(movingPitchFx, 'downward pitch = (speed + plane speed) × cadence').toBe((speedFx + moveSpeedFx) * cadenceTicks);
    const continuity = (pitchFx: number): number => Math.min(1, (BEAM_SEGMENT_HEIGHT_PX * 256) / pitchFx);
    expect(continuity(restPitchFx), `rest continuity (${(continuity(restPitchFx) * 100).toFixed(1)}%)`).toBeGreaterThanOrEqual(0.9);
    expect(continuity(movingPitchFx), `moving continuity (${(continuity(movingPitchFx) * 100).toFixed(1)}%)`).toBeGreaterThanOrEqual(0.9);
  });
});

/* ------------------------------------------------------------------ */
/* Five weapon-bound planes                                            */
/* ------------------------------------------------------------------ */

describe('v0.7 Budget Gate — six weapon-bound planes resolve cleanly', () => {
  it('every plane resolves on PlayerState.combatStats exactly as WEAPON_PLANES declares and launches with its stock bombs / shields / lives (P1/P2 never alias)', () => {
    expect(Object.keys(WEAPON_PLANES).sort()).toEqual([...ALL_6_WEAPON_IDS].sort());
    for (const weaponId of ALL_6_WEAPON_IDS) {
      const plane = WEAPON_PLANES[weaponId];
      const world = makeSoloWorld({ weaponId, level: 1 });
      const p = world.players[0];
      expect(p.weaponId, `${weaponId} bound plane`).toBe(weaponId);
      expect(pilotHitboxRadiusFx(p), `${weaponId} hitbox`).toBe(plane.hitboxRadiusFx);
      expect(effectiveMoveSpeedFx(p), `${weaponId} speed`).toBe(plane.moveSpeedFx);
      expect(effectiveFocusSpeedFx(p), `${weaponId} focus`).toBe(plane.focusSpeedFx);
      expect(effectiveFocusSpeedFx(p) * 2, `${weaponId} exact 50% dodge`).toBe(effectiveMoveSpeedFx(p));
      expect(effectiveGrazeRadiusFx(p), `${weaponId} graze`).toBe(plane.grazeRadiusFx);
      expect(effectiveMaxShieldCharges(p), `${weaponId} shields`).toBe(plane.maxShieldCharges);
      expect(effectiveMaxBombs(p), `${weaponId} bombs`).toBe(plane.maxBombs);
      expect(effectiveCapacitorRateBps(p), `${weaponId} capacitor rate`).toBe(BPS_ONE + plane.capacitorRateBonusBps);
      expect([p.lives, p.bombs, p.shieldCharges], `${weaponId} stock`).toEqual([plane.lives, plane.startBombs, plane.startShieldCharges]);
      expect(plane.lives).toBe(3);
      expect([p.upgradeMask, p.moduleMask, p.modules.length], `${weaponId} bare launch`).toEqual([0, 0, 0]);
      expect(p.combatStats.systemFlags).toBe(0);
      expect(world.contentHash).toBe(CONTENT_HASH);
      const coopInit = createV07WorldInit({ seed: 1, sectorId: 'sec_1_emerald_foothills', registry: QUIET_REGISTRY, weapons: [weaponId, weaponId] });
      const coop = createWorldState(coopInit);
      expect(coop.players[0].combatStats).not.toBe(coop.players[1].combatStats);
      expect(coop.players[1].combatStats).toEqual(coop.players[0].combatStats);
      expect(coop.players[1].weaponId).toBe(weaponId);
    }
  });

  it('chassis rules are live: Wasp no-bomb-bay pickup payout, Fire Shark 3-bomb bay, Bulwark dual shields at -15% Capacitor, Lancer +25% Capacitor, Shrike the fastest hull', () => {
    const wasp = makeSoloWorld({ weaponId: 'wpn_seeker', level: 1 });
    const wp = wasp.players[0];
    wp.shieldCharges = 0;
    wp.capacitorGauge = 0;
    const score0 = wasp.economy.score;
    spawnPickup(wasp, 'bomb', wp.x, wp.y, 0);
    stepWorld(wasp, 0, 0, QUIET_REGISTRY);
    expect([wp.bombs, wp.combatStats.maxBombs], 'Wasp never gains a bomb').toEqual([0, 0]);
    expect(wasp.economy.score - score0, 'Wasp pickup pays Score').toBe(NO_BAY_BOMB_SCORE);
    expect(wp.capacitorGauge, 'Wasp pickup pays raw Capacitor (+ the tick trickle)').toBe(NO_BAY_BOMB_CAPACITOR + CAPACITOR_TRICKLE_PER_TICK);
    expect(wp.bombFragmentGauge).toBe(0);

    const shark = makeSoloWorld({ weaponId: 'wpn_flamer', level: 1 });
    expect([shark.players[0].bombs, shark.players[0].combatStats.maxBombs], 'Fire Shark 2/3').toEqual([2, 3]);
    const bulwark = makeSoloWorld({ weaponId: 'wpn_flame', level: 1 });
    const bp = bulwark.players[0];
    expect([bp.shieldCharges, effectiveMaxShieldCharges(bp)], 'Bulwark launches shield-full').toEqual([2, 2]);
    expect(effectiveCapacitorRateBps(bp), 'Bulwark neutral Capacitor').toBe(10_000);
    const lancer = makeSoloWorld({ weaponId: 'wpn_beam', level: 1 });
    expect(effectiveCapacitorRateBps(lancer.players[0]), 'Lancer +25% Capacitor').toBe(12_500);
    expect(effectiveCapacitorRateBps(wasp.players[0]), 'Wasp neutral Capacitor').toBe(10_000);
    expect(WEAPON_PLANES.wpn_spread.moveSpeedFx, 'Shrike is the fastest plane').toBe(Math.max(...ALL_6_WEAPON_IDS.map((id) => WEAPON_PLANES[id].moveSpeedFx)));
    expect(WEAPON_PLANES.wpn_seeker.grazeRadiusFx, 'Wasp owns the widest graze ring').toBe(Math.max(...ALL_6_WEAPON_IDS.map((id) => WEAPON_PLANES[id].grazeRadiusFx)));
    const glaive = makeSoloWorld({ weaponId: 'wpn_chakram', level: 1 });
    expect([glaive.players[0].bombs, glaive.players[0].combatStats.maxBombs], 'Cobalt Glaive 1/2').toEqual([1, 2]);
    expect(WEAPON_PLANES.wpn_chakram.chassisRule, 'Cobalt Glaive kinetic_catch rule').toBe('kinetic_catch');
  });
});

/* ------------------------------------------------------------------ */
/* Ordnance-only interceptors (ordnance content sanity)               */
/* ------------------------------------------------------------------ */

const ORDNANCE_KINDS: readonly Exclude<OrdnanceKind, 'none'>[] = ['missile', 'mine', 'heavy_rocket'];

function spawnStationaryOrdnance(world: WorldState, kind: Exclude<OrdnanceKind, 'none'>, dxPx: number, dyPx: number): number {
  const p1 = world.players[0];
  const index = allocEnemyBullet(world);
  const def = ORDNANCE[kind]!;
  const b = world.pools.enemyBullets[index]!;
  b.x = p1.x + fxFromInt(dxPx);
  b.y = p1.y - fxFromInt(dyPx);
  b.vx = 0;
  b.vy = 0;
  b.radiusFx = def.hitboxRadiusFx;
  b.ordnanceKind = kind;
  b.hpSub = def.hpSub;
  b.maxHpSub = def.hpSub;
  b.maxAgeTicks = 10_000;
  b.grazeEligible = false;
  return index;
}

describe('v0.7 Budget Gate — destructible ordnance content & base weapon pass-through', () => {
  it('missile, mine and heavy_rocket are destructible ordnance with integer SubHp and hitboxes; base wpn_flame passes through without damaging them', () => {
    for (const kind of ORDNANCE_KINDS) {
      const def = ORDNANCE[kind]!;
      expect(Number.isInteger(def.hpSub) && def.hpSub > 0, `${kind} hpSub`).toBe(true);
      expect(Number.isInteger(def.hitboxRadiusFx) && def.hitboxRadiusFx > 0, `${kind} hitbox`).toBe(true);
      expect(ENEMIES.enemy_retrofit_zeppelin, 'zeppelin carrier exists').toBeDefined();
      const world = makeSoloWorld({ weaponId: 'wpn_flame', level: 4 });
      const index = spawnStationaryOrdnance(world, kind, 0, 60);
      const bullet = world.pools.enemyBullets[index]!;
      for (let t = 0; t < 120; t++) stepWorld(world, INPUT_BIT.FIRE, 0, QUIET_REGISTRY);
      expect(bullet.active, `${kind} still airborne`).toBe(true);
      expect(bullet.hpSub, `${kind} untouched`).toBe(def.hpSub);
    }
  });
});
