/**
 * Fire Sharker v0.7 — Phase 4D LOCKED Analytic TTK Gate (IMPLEMENTATION_PLAN_V0.7.md §2.4, §5.11).
 *
 * Upgrades the Phase 0A characterization into the locked balance gate on `v07/p4-balance`:
 *   - 400 Core Refit cells (S1–S10 × 5 weapons × solo/2P × T0/T5 × min/peak) + 100 Core Arcade Pure T5 cells,
 *   - 360 Classic Refit cells (C2–C10 × 5 weapons × solo/2P × T0/T5 × min/peak) + 180 Classic Arcade Pure T5 cells,
 *   every one strictly inside `(12, 70) s` (D-076; v0.9 c1/g1: the 60 Classic C10 finale cells inside `(12, 110) s`, owner
 *   call; Core V2 D-082: the 50 Core S10 3-Form Crimson Sovereign finale cells share that `(12, 110) s` ceiling) with the
 *   frozen §2.4 formula, the authored `bossHpMultBps`, the recast Threat Ranks, and stage-exact `K_min`
 *   from the real 45-card `bossFloorDeltaBps` sums and `K_peak` from the `bossPeakDeltaBps` sums (Overhauls v3).
 *
 * Cell definitions (Phase 4A / 4B balance contract):
 *   - Core Refit min  = par P-level (`PAR_BUILD_BY_SECTOR`) × `K_min` (weakest legal `parOverhaulCount` pick).
 *   - Core Refit peak = par P-level × `K_peak` (strongest legal `parOverhaulCount` pick).
 *   - Classic Refit min  = par P-level (`CLASSIC_PAR_BUILD_BY_STAGE`) × `K_min`.
 *   - Classic Refit peak = Lv 6 × `K_peak`, less the 4 × 3.5 % bomb ceiling (Classic hands out MAX weapons early).
 *   - Core Arcade Pure T5  = par P-level, 0 Overhauls, `ARCADE_PURE_BOSS_HP_BPS`, solo/2P.
 *   - Classic Arcade Pure T5 = {par P-level, Lv 6 − bomb ceiling} × 0 Overhauls × `ARCADE_PURE_BOSS_HP_BPS`, solo/2P.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { CLASSIC_PAR_BUILD_BY_STAGE, CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import { CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef, MAX_THREAT_RANK, THREAT_RANKS } from '@content/threatRanks';
import { ARCADE_PURE_BOSS_HP_BPS, PAR_BUILD_BY_SECTOR, type ParBuild } from '@content/draftSchedule';
import {
  OVERHAUL_BOSS_BAND_MAX_BPS,
  OVERHAUL_BOSS_BAND_MIN_BPS,
  capstoneCount,
  declaredBossFloorDeltaBps,
  declaredBossPeakDeltaBps,
  nextUpgradeInFamily,
} from '@content/weaponUpgrades';
import type { WeaponId, WeaponLevel } from '@content/types';
import { BPS_ONE, BOSS_CORE_ARMOR_MULT_BPS, DMG_SCALE } from '@sim/constants';
import { overhaulBossFloorTargetBps, overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
import {
  ALL_5_WEAPON_IDS,
  ALL_6_LEVELS,
  ALL_V07_BOSS_IDS,
  ALL_V07_SECTOR_BOSS_CELLS,
  CLASSIC_BOSS_IDS,
  CLASSIC_BOSS_SECTOR_IDS,
  CORE_BOSS_IDS,
  CORE_SECTOR_IDS,
  EXPECTED_V06_DPS,
  K_OVERHAUL_MIN,
  K_OVERHAUL_NONE,
  K_OVERHAUL_PEAK,
  OVERHAUL_BOSS_BUDGET_BPS,
  PEAK_BOMB_CEILING_FRACTION,
  V07_TTK_BAND_SEC,
  WEAPON_UPTIME_FACTOR,
  bossHpBreakdown,
  bossSoloEffectiveHp,
  coreArmorHpMultiplier,
  emittedDpsHpPerSec,
  overhaulFactorFromBps,
  type SectorBossCell,
  ttkSeconds,
  ttkWithPeakBombCeiling,
  type TtkInput,
} from '../sim/helpers/ttkEnvelope';

/** Canonical 600-tick (10 s @ 60 Hz) DPS measurement window from `budgets.test.ts`. */
const PAR_TTK_WINDOW_TICKS = 600;

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 4D — TTK envelope catalogue (6 Core + 9 Classic bosses)', () => {
  it('derives the 6 Core bosses from sectorOrder and the 9 Classic bosses from classicSectorOrder (classic_s1 has bossId null)', () => {
    expect(CORE_SECTOR_IDS).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
      'sec_7_volcanic_caldera',
      'sec_8_tempest_trench',
      'sec_9_iron_bastion',
      'sec_10_apex_overlord',
    ]);
    expect(CORE_BOSS_IDS).toEqual([
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
      'boss_s5_cryo_carrier',
      'boss_s6_otakebi',
      'boss_s7_magma_behemoth',
      'boss_s8_storm_kraken',
      'boss_s9_aegis_monolith',
      'boss_s10_crimson_sovereign',
    ]);
    expect(CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId === null)).toEqual(['classic_s1']);
    expect(CLASSIC_BOSS_SECTOR_IDS).toEqual([
      'classic_s2',
      'classic_s3',
      'classic_s4',
      'classic_s5',
      'classic_s6',
      'classic_s7',
      'classic_s8',
      'classic_s9',
      'classic_s10',
    ]);
    expect(CLASSIC_BOSS_IDS).toEqual([
      'boss_c2_gantry',
      'boss_c3_battleship',
      'boss_c4_rail_dome',
      'boss_c5_hover_tank',
      'boss_c6_super_bomber',
      'boss_c7_bomber_trio',
      'boss_c8_carrier',
      'boss_c9_hovercraft_trio',
      'boss_c10_mega_fortress',
    ]);
    expect(CLASSIC_BOSS_IDS).toEqual(Object.keys(CLASSIC_BOSSES));
    expect(ALL_V07_BOSS_IDS).toHaveLength(19);
    expect([...ALL_V07_BOSS_IDS].sort()).toEqual(Object.keys(BOSSES).sort());
  });

  it('freezes the §2.4 constants: u_w 0.44 / 0.31, C_coop 1.0 / 0.9, K band [1.00, 1.60], 4 × 3.5 % bomb ceiling, band [12, 70] s', () => {
    expect(WEAPON_UPTIME_FACTOR).toEqual({ wpn_seeker: 0.44, wpn_spread: 0.31, wpn_flame: 0.31, wpn_beam: 0.31, wpn_flamer: 0.31 });
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(17_500);
    expect(K_OVERHAUL_NONE).toBe(1);
    expect(K_OVERHAUL_MIN).toBe(1);
    expect(K_OVERHAUL_PEAK).toBe(1.6);
    expect(overhaulFactorFromBps(10_000)).toBe(1);
    expect(PEAK_BOMB_CEILING_FRACTION).toBeCloseTo(0.14, 12);
    expect(ttkWithPeakBombCeiling(100)).toBeCloseTo(86, 12);
    expect(V07_TTK_BAND_SEC).toEqual({ min: 12, max: 70 });
    expect(BOSS_CORE_ARMOR_MULT_BPS).toBe(2_500);
    for (const bossId of ALL_V07_BOSS_IDS) expect(coreArmorHpMultiplier(CONTENT_REGISTRY.bosses[bossId])).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/* Emitted DPS & boss HP conventions                                   */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 4D — emitted DPS and boss effective HP match the budgets.test.ts conventions', () => {
  it('analytic emitted DPS equals the frozen EXPECTED_V06_DPS tables byte-for-byte at every Lv 1–6', () => {
    for (const weaponId of ALL_5_WEAPON_IDS) {
      const def = CONTENT_REGISTRY.weapons[weaponId];
      expect(def.tiers).toHaveLength(6);
      for (const level of ALL_6_LEVELS) {
        expect(PAR_TTK_WINDOW_TICKS % def.tiers[level - 1]!.cooldownTicks, `${weaponId} Lv${level} cd`).toBe(0);
        expect(emittedDpsHpPerSec(weaponId, level)).toBe(EXPECTED_V06_DPS[weaponId][level - 1]);
      }
    }
  });

  it('BossDef.maxHpSub is the core-only pool; bombDamageCapSub = 3.5 % of core+parts on Core but 3.5 % of the core alone on Classic', () => {
    for (const bossId of ALL_V07_BOSS_IDS) {
      const def = CONTENT_REGISTRY.bosses[bossId];
      const breakdown = bossHpBreakdown(bossId);
      expect(def.maxHpSub, bossId).toBe(breakdown.coreHpSub);
      expect(breakdown.totalHpSub, bossId).toBe(breakdown.coreHpSub + breakdown.partsHpSub);
      const capBasis = bossId.startsWith('boss_c') ? breakdown.coreHpSub : breakdown.totalHpSub;
      expect(def.bombDamageCapSub, bossId).toBe((capBasis * 35) / 1_000);
    }
  });

  it('Core solo raw HP is monotonic S1 → S10 [6800..31200] HP', () => {
    const expected = [6_800, 10_400, 14_400, 16_200, 20_400, 24_800, 26_400, 28_000, 29_600, 31_200];
    CORE_BOSS_IDS.forEach((bossId, i) => {
      expect(bossSoloEffectiveHp(bossId), bossId).toBe(expected[i]);
      if (i > 0) expect(bossSoloEffectiveHp(bossId), bossId).toBeGreaterThan(bossSoloEffectiveHp(CORE_BOSS_IDS[i - 1]!));
    });
  });

  it('Classic solo effective HP is pinned [10080, 5664, 13440, 7040, 9280, 9600, 8160, 16640, 12240] HP (raw rebuilt boss pools; Phase 4B bossHpMultBps restores the monotonic ladder)', () => {
    const expected = [10_080, 5_664, 13_440, 7_040, 9_280, 9_600, 8_160, 16_640, 12_240];
    CLASSIC_BOSS_IDS.forEach((bossId, i) => expect(bossSoloEffectiveHp(bossId), bossId).toBe(expected[i]));
  });

  it('core armor: S1–S5 & S7–S9 cores are guarded (×4 effective HP while their parts stand), S6 Otakebi & S10 Sovereign (parts_destroyed) never are; every Classic core is guarded', () => {
    const guardable = ALL_V07_BOSS_IDS.map((bossId) => bossHpBreakdown(bossId).coreArmoredWhilePartsLive);
    expect(guardable.slice(0, 10)).toEqual([true, true, true, true, true, false, true, true, true, false]);
    expect(guardable.slice(10)).toEqual([true, true, true, true, true, true, true, true, true]);
    for (const bossId of ALL_V07_BOSS_IDS) {
      const breakdown = bossHpBreakdown(bossId);
      const unarmored = bossSoloEffectiveHp(bossId, 'unarmored');
      const armored = bossSoloEffectiveHp(bossId, 'armored');
      expect(unarmored, bossId).toBe(breakdown.totalHpSub / DMG_SCALE);
      if (breakdown.coreArmoredWhilePartsLive) {
        expect(armored - unarmored, bossId).toBeCloseTo((breakdown.coreHpSub * 3) / DMG_SCALE, 9);
      } else {
        expect(armored, bossId).toBe(unarmored);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Analytic matrix                                                     */
/* ------------------------------------------------------------------ */

interface Cell {
  readonly label: string;
  readonly ttkSec: number;
  readonly input: TtkInput;
}

function allCells(): Cell[] {
  const cells: Cell[] = [];
  for (const bossId of ALL_V07_BOSS_IDS) {
    for (const weaponId of ALL_5_WEAPON_IDS) {
      for (const level of ALL_6_LEVELS) {
        for (const pilots of ['solo', 'coop2p'] as const) {
          for (const threatRank of [0, MAX_THREAT_RANK]) {
            for (const overhaulK of [K_OVERHAUL_MIN, K_OVERHAUL_PEAK]) {
              const input: TtkInput = { bossId, weaponId, weaponLevel: level, pilots, threatRank, overhaulK };
              cells.push({ label: `${bossId} ${weaponId} Lv${level} ${pilots} T${threatRank} K${overhaulK}`, input, ttkSec: ttkSeconds(input) });
            }
          }
        }
      }
    }
  }
  return cells;
}

const CELLS: readonly Cell[] = allCells();

describe('v0.7 Phase 4D — frozen analytic TTK formula over the raw 3_600-cell matrix (structural identities)', () => {
  it('covers 19 bosses × 5 weapons × Lv 1–6 × solo/2P × T0/T5 × K_min/K_peak = 4_560 finite positive cells', () => {
    expect(CELLS).toHaveLength(19 * 5 * 6 * 2 * 2 * 2);
    for (const cell of CELLS) {
      expect(Number.isFinite(cell.ttkSec), cell.label).toBe(true);
      expect(cell.ttkSec, cell.label).toBeGreaterThan(0);
    }
  });

  it('structural identities: TTK = HP / (DPS × u_w × K), 2P = 0.9× solo, T5 = bossHpBps ratio, Arcade Pure = 0.85×, Lv 6 < Lv 1', () => {
    for (const bossId of ALL_V07_BOSS_IDS) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const base = { bossId, weaponId, weaponLevel: 6 } as const;
        const solo = ttkSeconds(base);
        expect(solo).toBeCloseTo(bossSoloEffectiveHp(bossId) / (emittedDpsHpPerSec(weaponId, 6) * WEAPON_UPTIME_FACTOR[weaponId]), 9);
        expect(ttkSeconds({ ...base, pilots: 'coop2p' }) / solo).toBeCloseTo(0.9, 12);
        expect(ttkSeconds({ ...base, threatRank: MAX_THREAT_RANK }) / solo).toBeCloseTo(getThreatRankDef(MAX_THREAT_RANK).bossHpBps / BPS_ONE, 12);
        expect(ttkSeconds({ ...base, overhaulK: K_OVERHAUL_PEAK }) / solo).toBeCloseTo(1 / 1.6, 12);
        expect(ttkSeconds({ ...base, overhaulK: K_OVERHAUL_MIN }) / solo).toBeCloseTo(1, 12);
        expect(ttkSeconds({ ...base, overhaulK: 2 }) / solo).toBeCloseTo(0.5, 12);
        expect(ttkSeconds({ ...base, stageHpMultBps: 8_500 }) / solo).toBeCloseTo(0.85, 12);
        expect(ttkSeconds({ ...base, arcadePure: true }) / solo).toBeCloseTo(0.85, 12);
        let previous = Number.POSITIVE_INFINITY;
        for (const level of ALL_6_LEVELS) {
          const ttk = ttkSeconds({ bossId, weaponId, weaponLevel: level });
          expect(ttk, `${bossId} ${weaponId} Lv${level}`).toBeLessThan(previous);
          previous = ttk;
        }
      }
    }
  });

  it('armored-core worst case is strictly slower than the parts-first fight wherever the core is guarded', () => {
    for (const bossId of ALL_V07_BOSS_IDS) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const input = { bossId, weaponId, weaponLevel: 6 } as const;
        const unarmored = ttkSeconds({ ...input, coreArmor: 'unarmored' });
        const armored = ttkSeconds({ ...input, coreArmor: 'armored' });
        if (bossHpBreakdown(bossId).coreArmoredWhilePartsLive) expect(armored, bossId).toBeGreaterThan(unarmored);
        else expect(armored, bossId).toBe(unarmored);
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* LOCKED v0.7 balance gate (640 + Arcade Pure cells)                  */
/* ------------------------------------------------------------------ */

/** Every end mask reachable with `picks` deterministic Refit Overhaul picks (next rank per family, <= 1 Capstone). */
function reachableMasks(weaponId: WeaponId, picks: number): readonly number[] {
  const out = new Set<number>();
  const recurse = (mask: number, left: number): void => {
    if (left === 0) {
      out.add(mask);
      return;
    }
    for (let family = 0; family < 3; family++) {
      const card = nextUpgradeInFamily(weaponId, family, mask);
      if (card === null) continue;
      if (card.isCapstone && capstoneCount(mask) >= 1) continue;
      recurse(mask | (1 << card.bit), left - 1);
    }
  };
  recurse(0, picks);
  return [...out];
}

/** Overhauls v3 (D-076) condition state: `floor` = every card condition unmet, `peak` = fully met. */
type ConditionState = 'floor' | 'peak';

/**
 * Refit v2 §4.3 / Overhauls v3: boss multiplier `K` of `mask` in one FOCUS state and one condition state. The
 * calibration scales each state's Overhaul boss hits to `T(mask, condition)` × the bare tier (`E(mask, focused)` per
 * focus state; the bare tier never depends on FOCUS), so both focus states realize the declared floor / peak `K` today.
 * A W8b card whose realized multiplier differs by focus state extends this model.
 */
function focusStateK(weaponId: WeaponId, mask: number, _focused: boolean, state: ConditionState): number {
  const sum = state === 'floor' ? declaredBossFloorDeltaBps(weaponId, mask) : declaredBossPeakDeltaBps(weaponId, mask);
  return overhaulFactorFromBps(BPS_ONE + sum);
}

/** The envelope models the slower of the two FOCUS states (Refit v2 §4.3). */
function slowerStateK(weaponId: WeaponId, mask: number, state: ConditionState): number {
  return Math.min(focusStateK(weaponId, mask, false, state), focusStateK(weaponId, mask, true, state));
}

/**
 * Stage-exact `K_min` (from the declared floor sums) / `K_peak` (from the declared peak sums) of every legal
 * `picks`-card build.
 */
function stageK(weaponId: WeaponId, picks: number): { readonly kMin: number; readonly kPeak: number } {
  const masks = reachableMasks(weaponId, picks);
  return {
    kMin: Math.min(...masks.map((mask) => slowerStateK(weaponId, mask, 'floor'))),
    kPeak: Math.max(...masks.map((mask) => slowerStateK(weaponId, mask, 'peak'))),
  };
}

type Campaign = 'core' | 'classic';
type GateKind = 'refit_min' | 'refit_peak' | 'pure_par' | 'pure_lv6';

interface GateCell {
  readonly label: string;
  readonly campaign: Campaign;
  readonly kind: GateKind;
  readonly ttkSec: number;
}

function parBuildFor(stage: SectorBossCell, campaign: Campaign): ParBuild {
  if (campaign === 'core') return PAR_BUILD_BY_SECTOR[CORE_SECTOR_IDS.indexOf(stage.sectorId as (typeof CORE_SECTOR_IDS)[number])]!;
  return CLASSIC_PAR_BUILD_BY_STAGE[CLASSIC_SECTOR_ORDER.indexOf(stage.sectorId as (typeof CLASSIC_SECTOR_ORDER)[number])]!;
}

function gateCells(): GateCell[] {
  const cells: GateCell[] = [];
  for (const stage of ALL_V07_SECTOR_BOSS_CELLS) {
    const campaign: Campaign = stage.sectorId.startsWith('classic_') ? 'classic' : 'core';
    const par = parBuildFor(stage, campaign);
    const parLevel = par.parWeaponLevel as WeaponLevel;
    for (const weaponId of ALL_5_WEAPON_IDS) {
      const { kMin, kPeak } = stageK(weaponId, par.parOverhaulCount);
      for (const pilots of ['solo', 'coop2p'] as const) {
        for (const threatRank of [0, MAX_THREAT_RANK]) {
          const base = { bossId: stage.bossId, weaponId, pilots, threatRank, stageHpMultBps: stage.bossHpMultBps } as const;
          const tag = `${stage.sectorId} ${weaponId} ${pilots} T${threatRank}`;
          cells.push({ label: `${tag} min Lv${parLevel} K${kMin.toFixed(2)}`, campaign, kind: 'refit_min', ttkSec: ttkSeconds({ ...base, weaponLevel: parLevel, overhaulK: kMin }) });
          const peak =
            campaign === 'core'
              ? ttkSeconds({ ...base, weaponLevel: parLevel, overhaulK: kPeak })
              : ttkWithPeakBombCeiling(ttkSeconds({ ...base, weaponLevel: 6, overhaulK: kPeak }));
          cells.push({ label: `${tag} peak K${kPeak.toFixed(2)}`, campaign, kind: 'refit_peak', ttkSec: peak });
        }
        const pure = { bossId: stage.bossId, weaponId, pilots, threatRank: MAX_THREAT_RANK, stageHpMultBps: stage.bossHpMultBps, arcadePure: true } as const;
        cells.push({ label: `${stage.sectorId} ${weaponId} ${pilots} T5 Arcade Pure Lv${parLevel}`, campaign, kind: 'pure_par', ttkSec: ttkSeconds({ ...pure, weaponLevel: parLevel }) });
        if (campaign === 'classic') {
          cells.push({ label: `${stage.sectorId} ${weaponId} ${pilots} T5 Arcade Pure Lv6 − bombs`, campaign, kind: 'pure_lv6', ttkSec: ttkWithPeakBombCeiling(ttkSeconds({ ...pure, weaponLevel: 6 })) });
        }
      }
    }
  }
  return cells;
}

const GATE: readonly GateCell[] = gateCells();
const strictlyInBand = (ttkSec: number): boolean => ttkSec > V07_TTK_BAND_SEC.min && ttkSec < V07_TTK_BAND_SEC.max;
/**
 * v0.9 c1 (owner call; D-076 floor 15 → 12 s): the 3-phase Classic C10 Mega Fortress finale is sized by live fight length (`average` human-bot
 * Fire Shark ~65 s), not by the analytic band, so its 60 cells get their own ceiling. v0.9 g1: the quad turret moved off the
 * core's column (live fights ×0.84 for Fire Shark, ×0.42 for Lancer at equal HP), so HP rose 22_300 → 26_700 and the ceiling
 * 90 → 110 s: strictly inside (12, 110) s (measured max 105.68 s, classic_s10 Wasp solo T5 Arcade Pure; was 88.27 s).
 * The analytic model has no geometry, so it cannot see the quad move.
 * Core V2 D-082: Core S10's 3-Form Crimson Sovereign finale shares that `(12, 110) s` ceiling (owner call: sized by live fight
 * length like Classic S10), so its 50 cells keep the 12 s floor and get the 110 s ceiling. Every other cell keeps the (12, 70) s band.
 */
const FINALE_ANALYTIC_MAX_SEC = 110;
const isC10Finale = (cell: GateCell): boolean => cell.label.startsWith('classic_s10 ');
const isCoreS10Finale = (cell: GateCell): boolean => cell.label.startsWith('sec_10_apex_overlord ');
const isFinale = (cell: GateCell): boolean => isC10Finale(cell) || isCoreS10Finale(cell);
const cellInBand = (cell: GateCell): boolean =>
  isFinale(cell) ? cell.ttkSec > V07_TTK_BAND_SEC.min && cell.ttkSec < FINALE_ANALYTIC_MAX_SEC : strictlyInBand(cell.ttkSec);
const select = (campaign: Campaign, kinds: readonly GateKind[]): readonly GateCell[] => GATE.filter((c) => c.campaign === campaign && kinds.includes(c.kind));
const effectiveRefitHp = (stage: SectorBossCell): number => (bossSoloEffectiveHp(stage.bossId) * stage.bossHpMultBps) / BPS_ONE;

describe('v0.7 Phase 4D — LOCKED balance constants (Threat 5 <= 1.15x, Arcade Pure 0.85x, Overhaul rail 1.75x)', () => {
  it('Threat 5 bossHpBps <= 11_500, ARCADE_PURE_BOSS_HP_BPS === 8_500, OVERHAUL_BOSS_BUDGET_BPS === 17_500', () => {
    expect(getThreatRankDef(MAX_THREAT_RANK).bossHpBps).toBeLessThanOrEqual(11_500);
    expect(THREAT_RANKS.map((r) => r.bossHpBps)).toEqual([10_000, 10_300, 10_600, 10_900, 11_200, 11_500]);
    expect(ARCADE_PURE_BOSS_HP_BPS).toBe(8_500);
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(17_500);
    expect([OVERHAUL_BOSS_BAND_MIN_BPS, OVERHAUL_BOSS_BAND_MAX_BPS]).toEqual([10_000, 16_000]);
  });

  it('every legal 5-pick end build (5 planes × 12) declares floor and peak K inside [1.00, 1.60] and the live targets never exceed them', () => {
    for (const weaponId of ALL_5_WEAPON_IDS) {
      const masks = reachableMasks(weaponId, 5);
      expect(masks, weaponId).toHaveLength(12);
      for (const mask of masks) {
        const tag = `${weaponId} 0b${mask.toString(2)}`;
        const floor = BPS_ONE + declaredBossFloorDeltaBps(weaponId, mask);
        const peak = BPS_ONE + declaredBossPeakDeltaBps(weaponId, mask);
        for (const declared of [floor, peak]) {
          expect(declared, tag).toBeGreaterThanOrEqual(OVERHAUL_BOSS_BAND_MIN_BPS);
          expect(declared, tag).toBeLessThanOrEqual(OVERHAUL_BOSS_BAND_MAX_BPS);
        }
        const liveFloor = overhaulBossFloorTargetBps(CONTENT_REGISTRY, weaponId, mask);
        const livePeak = overhaulBossPeakTargetBps(CONTENT_REGISTRY, weaponId, mask);
        expect(livePeak, `${tag} live peak`).toBeLessThanOrEqual(peak);
        expect(liveFloor, `${tag} live floor`).toBeLessThanOrEqual(floor);
        expect(liveFloor, `${tag} live floor`).toBeLessThanOrEqual(livePeak);
        expect(liveFloor, `${tag} live floor`).toBeGreaterThanOrEqual(OVERHAUL_BOSS_BAND_MIN_BPS);
        // The runtime rail always leaves headroom over the declared peak.
        expect(livePeak, `${tag} live peak`).toBeLessThan(OVERHAUL_BOSS_BUDGET_BPS);
      }
    }
  });

  it('Core S1–S10 effective Refit boss HP climbs strictly 6_256 → 21_216', () => {
    const core = ALL_V07_SECTOR_BOSS_CELLS.slice(0, 10);
    expect(core.map((s) => s.bossHpMultBps)).toEqual([9_200, 9_400, 9_100, 8_800, 8_300, 7_500, 7_400, 7_200, 7_000, 6_800]);
    const ladder = core.map(effectiveRefitHp);
    const expected = [6_256, 9_776, 13_104, 14_256, 16_932, 18_600, 19_536, 20_160, 20_720, 21_216];
    ladder.forEach((hp, i) => expect(hp, core[i]!.sectorId).toBeCloseTo(expected[i]!, 6));
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]!).toBeGreaterThan(ladder[i - 1]!);
  });

  it('Classic C2–C9 effective Refit boss HP climbs strictly 7_902.72 → 21_299.2; C10 finale sized by fight length at 32_680.8 (v0.9 g1; classic_s1 has no end boss)', () => {
    expect(CLASSIC_SECTORS.classic_s1.bossId).toBeNull();
    expect(CLASSIC_SECTORS.classic_s1.bossHpMultBps).toBeUndefined();
    const classic = ALL_V07_SECTOR_BOSS_CELLS.slice(10);
    expect(classic.map((s) => s.sectorId)).toEqual(CLASSIC_BOSS_SECTOR_IDS);
    expect(classic.map((s) => s.bossHpMultBps)).toEqual([7_840, 15_700, 10_300, 20_000, 22_600, 22_000, 26_000, 12_800, 26_700]);
    const ladder = classic.map(effectiveRefitHp);
    const expected = [7_902.72, 8_892.48, 13_843.2, 14_080, 20_972.8, 21_120, 21_216, 21_299.2, 32_680.8];
    ladder.forEach((hp, i) => expect(hp, classic[i]!.sectorId).toBeCloseTo(expected[i]!, 6));
    // Strict ladder over the 2-phase bosses C2–C9; the 3-phase C10 finale is sized by live fight length instead (owner call).
    for (let i = 1; i < ladder.length - 1; i++) expect(ladder[i]!).toBeGreaterThan(ladder[i - 1]!);
  });
});

describe('v0.7 Phase 4D — LOCKED analytic TTK gate: every cell strictly inside (12, 70) s (Classic C10 & Core S10 finales: (12, 110) s, D-076 / D-082)', () => {
  it('covers 400 Core Refit + 100 Core Arcade Pure T5 + 360 Classic Refit + 180 Classic Arcade Pure T5 = 1040 cells', () => {
    expect(select('core', ['refit_min', 'refit_peak'])).toHaveLength(400);
    expect(select('core', ['pure_par', 'pure_lv6'])).toHaveLength(100);
    expect(select('classic', ['refit_min', 'refit_peak'])).toHaveLength(360);
    expect(select('classic', ['pure_par', 'pure_lv6'])).toHaveLength(180);
    expect(GATE).toHaveLength(1040);
    expect(select('core', ['refit_min', 'refit_peak']).length + select('classic', ['refit_min', 'refit_peak']).length).toBe(760);
  });

  it.each([
    ['Core Refit (400)', 'core', ['refit_min', 'refit_peak']],
    ['Core Arcade Pure T5 (100)', 'core', ['pure_par']],
    ['Classic Refit (360)', 'classic', ['refit_min', 'refit_peak']],
    ['Classic Arcade Pure T5 (180)', 'classic', ['pure_par', 'pure_lv6']],
  ] as const)('%s: every cell strictly inside (12, 70) s (Classic C10 & Core S10 finales (12, 110) s)', (_label, campaign, kinds) => {
    const cells = select(campaign, kinds);
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(Number.isFinite(cell.ttkSec), cell.label).toBe(true);
      expect(cellInBand(cell), `${cell.label} = ${cell.ttkSec.toFixed(2)} s`).toBe(true);
    }
  });

  it('pins the locked envelope extremes (Core S1–S9 24.65–67.00 s, Classic C2–C9 12.06–69.87 s, C10 finale max 105.68 s; Core S10 finale band-only)', () => {
    const extremes = (campaign: Campaign, cells: readonly GateCell[] = GATE.filter((c) => !isFinale(c))): readonly [GateCell, GateCell] => {
      const sorted = [...cells.filter((c) => c.campaign === campaign)].sort((a, b) => a.ttkSec - b.ttkSec);
      return [sorted[0]!, sorted[sorted.length - 1]!];
    };
    const [coreMin, coreMax] = extremes('core');
    // Overhauls v3 W8b: Shrike 2P peak K 1.56 at S5 (was 33.45, Shrike peak K 1.26); Torch solo T5 floor K 0.94 at S6 (was 68.17).
    // Overhauls v4 W10: no floor under 1.00×, so the max is the Wasp Arcade Pure cell again (Torch was 68.96).
    // balance-v5: Shrike ×1.15 makes its 2P peak at S5 faster (was 27.01).
    // Core V2 D-082: Core S10 moved to the finale band, so the S1–S9 max is the S9 Wasp Arcade Pure cell (was 68.61 at S10).
    // W3 D-085: Schedule B grants S5×2 Overhauls (4 arriving at S6), so Shrike 2P T0 peak K 1.56 at S6 becomes min (24.33 s, was 25.14 s at S5).
    // Plane-parity W2A: Shrike Breach peak 2600 -> 2400 bps keeps 5-pick ceiling 1.59x with Slipstream II/Flak I-II at 500, so 4-pick S6 peak is K 1.54 (24.65 s, was 24.33 s).
    expect(coreMin.ttkSec, coreMin.label).toBeCloseTo(24.65, 2);
    expect(coreMax.ttkSec, coreMax.label).toBeCloseTo(67.0, 2);
    const [classicMin, classicMax] = extremes('classic');
    // Overhauls v3 W8b: Shrike 2P peak K 1.15 at C2 (was 15.05); the max stays the Wasp at C7 (its floors sit at K 1.15).
    // balance-v5: Shrike ×1.15 (was 13.87). ×1.15 is the most the 12 s floor allows here with u_w = 0.31.
    expect(classicMin.ttkSec, classicMin.label).toBeCloseTo(12.06, 2);
    expect(classicMax.ttkSec, classicMax.label).toBeCloseTo(69.87, 2);
    const finale = GATE.filter(isC10Finale);
    expect(finale).toHaveLength(60);
    const [, finaleMax] = extremes('classic', finale);
    // Overhauls v3 W8b: Torch solo T5 floor K 0.94 (was 105.68, Wasp Arcade Pure; v0.9 g1: was 88.27 at HP 22_300).
    // Overhauls v4 W10: Torch floors rise to ≥ 1.00×, so the max is the Wasp Arcade Pure cell again (was 106.91).
    expect(finaleMax.ttkSec, finaleMax.label).toBeCloseTo(105.68, 2);
    // Core S10 finale: only the D-082 band is pinned. Its 3-form rebuild (Wave 2B) may re-pool the HP, and the ceiling is sized
    // by live fight length, which this analytic model cannot see.
    const coreFinale = GATE.filter(isCoreS10Finale);
    expect(coreFinale).toHaveLength(50);
    for (const cell of coreFinale) expect(cellInBand(cell), `${cell.label} = ${cell.ttkSec.toFixed(2)} s`).toBe(true);
  });

  it('band ordering: K_peak never slower than K_min, 2P never slower than solo, T5 never faster than T0', () => {
    for (const stage of ALL_V07_SECTOR_BOSS_CELLS) {
      for (const weaponId of ALL_5_WEAPON_IDS) {
        const par = parBuildFor(stage, stage.sectorId.startsWith('classic_') ? 'classic' : 'core');
        const { kMin, kPeak } = stageK(weaponId, par.parOverhaulCount);
        expect(kPeak, `${stage.sectorId} ${weaponId}`).toBeGreaterThanOrEqual(kMin);
        if (par.parOverhaulCount === 0) expect(kMin).toBe(1);
        const base = { bossId: stage.bossId, weaponId, weaponLevel: par.parWeaponLevel as WeaponLevel, stageHpMultBps: stage.bossHpMultBps } as const;
        expect(ttkSeconds({ ...base, pilots: 'coop2p' })).toBeLessThan(ttkSeconds(base));
        expect(ttkSeconds({ ...base, threatRank: MAX_THREAT_RANK })).toBeGreaterThan(ttkSeconds(base));
      }
    }
  });
});
