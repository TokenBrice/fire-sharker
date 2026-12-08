/**
 * Fire Sharker v0.7 — Phase 0 Seat 0A TTK Envelope Characterization (IMPLEMENTATION_PLAN_V0.7.md §2.4).
 *
 * Exercises the frozen analytic helper across all 6 Core + 9 Classic bosses × 5 weapons on `v07-base`:
 * every cell is finite & positive, the structural identities of the formula hold, and the HEAD baseline
 * envelope is pinned so Phase 4D can upgrade this file to the strict `[15, 70] s` gate deliberately.
 * MUST PASS on `v07-base` (zero `src/` changes).
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import { CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef, MAX_THREAT_RANK } from '@content/threatRanks';
import { PAR_BUILD_BY_SECTOR } from '@content/draftSchedule';
import type { BossId, WeaponId } from '@content/types';
import { BPS_ONE, BOSS_CORE_ARMOR_MULT_BPS, DMG_SCALE } from '@sim/constants';
import {
  ALL_5_WEAPON_IDS,
  ALL_6_LEVELS,
  ALL_V07_BOSS_IDS,
  CLASSIC_BOSS_IDS,
  CLASSIC_BOSS_SECTOR_IDS,
  CORE_BOSS_IDS,
  CORE_SECTOR_IDS,
  EXPECTED_V06_DPS,
  K_OVERHAUL_MIN,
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
  ttkSeconds,
  ttkWithPeakBombCeiling,
  type TtkInput,
} from '../sim/helpers/ttkEnvelope';

/** Canonical 600-tick (10 s @ 60 Hz) DPS measurement window from `budgets.test.ts`. */
const PAR_TTK_WINDOW_TICKS = 600;
/** Reference weapon for the pinned baseline tables (ballistic, `u_w = 0.31`). */
const REFERENCE_WEAPON: WeaponId = 'wpn_spread';

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 0A — TTK envelope catalogue (6 Core + 9 Classic bosses)', () => {
  it('derives the 6 Core bosses from sectorOrder and the 9 Classic bosses from classicSectorOrder (classic_s1 has bossId null)', () => {
    expect(CORE_SECTOR_IDS).toEqual([
      'sec_1_emerald_foothills',
      'sec_2_azure_armada',
      'sec_3_foundry_rail',
      'sec_4_scorched_dune',
      'sec_5_frostbound_perimeter',
      'sec_6_sky_citadel',
    ]);
    expect(CORE_BOSS_IDS).toEqual([
      'boss_s1_colossus',
      'boss_s2_dreadnought',
      'boss_s3_rail_fortress',
      'boss_s4_twin_leviathan',
      'boss_s5_cryo_carrier',
      'boss_s6_otakebi',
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
    expect(ALL_V07_BOSS_IDS).toHaveLength(15);
    expect([...ALL_V07_BOSS_IDS].sort()).toEqual(Object.keys(BOSSES).sort());
  });

  it('freezes the §2.4 constants: u_w 0.44 / 0.31, C_coop 1.0 / 0.9, K_peak 1.45, 4 × 3.5 % bomb ceiling, band [15, 70] s', () => {
    expect(WEAPON_UPTIME_FACTOR).toEqual({ wpn_seeker: 0.44, wpn_spread: 0.31, wpn_flame: 0.31, wpn_beam: 0.31, wpn_flamer: 0.31 });
    expect(OVERHAUL_BOSS_BUDGET_BPS).toBe(14_500);
    expect(K_OVERHAUL_MIN).toBe(1);
    expect(K_OVERHAUL_PEAK).toBe(1.45);
    expect(overhaulFactorFromBps(10_000)).toBe(1);
    expect(PEAK_BOMB_CEILING_FRACTION).toBeCloseTo(0.14, 12);
    expect(ttkWithPeakBombCeiling(100)).toBeCloseTo(86, 12);
    expect(V07_TTK_BAND_SEC).toEqual({ min: 15, max: 70 });
    expect(BOSS_CORE_ARMOR_MULT_BPS).toBe(2_500);
    for (const bossId of ALL_V07_BOSS_IDS) expect(coreArmorHpMultiplier(CONTENT_REGISTRY.bosses[bossId])).toBe(4);
  });
});

/* ------------------------------------------------------------------ */
/* Emitted DPS & boss HP conventions                                   */
/* ------------------------------------------------------------------ */

describe('v0.7 Phase 0A — emitted DPS and boss effective HP match the budgets.test.ts conventions', () => {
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

  it('Core solo effective HP is the v0.5 par-TTK table [6800, 10400, 14400, 16200, 20400, 24800] HP, monotonic S1 → S6', () => {
    const expected = [6_800, 10_400, 14_400, 16_200, 20_400, 24_800];
    CORE_BOSS_IDS.forEach((bossId, i) => {
      expect(bossSoloEffectiveHp(bossId), bossId).toBe(expected[i]);
      if (i > 0) expect(bossSoloEffectiveHp(bossId), bossId).toBeGreaterThan(bossSoloEffectiveHp(CORE_BOSS_IDS[i - 1]!));
    });
  });

  it('Classic solo effective HP is pinned [5760, 6640, 7280, 6880, 8160, 8640, 8160, 9360, 11440] HP (C5 < C4 and C8 < C7 on HEAD; Phase 4B re-tunes)', () => {
    const expected = [5_760, 6_640, 7_280, 6_880, 8_160, 8_640, 8_160, 9_360, 11_440];
    CLASSIC_BOSS_IDS.forEach((bossId, i) => expect(bossSoloEffectiveHp(bossId), bossId).toBe(expected[i]));
  });

  it('core armor: S1–S5 cores are guarded (×4 effective HP while their parts stand), S6 Otakebi (parts_destroyed) never is; every Classic core is guarded', () => {
    const guardable = ALL_V07_BOSS_IDS.map((bossId) => bossHpBreakdown(bossId).coreArmoredWhilePartsLive);
    expect(guardable.slice(0, 6)).toEqual([true, true, true, true, true, false]);
    expect(guardable.slice(6)).toEqual([true, true, true, true, true, true, true, true, true]);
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
const inBand = (ttkSec: number): boolean => ttkSec >= V07_TTK_BAND_SEC.min && ttkSec <= V07_TTK_BAND_SEC.max;

describe('v0.7 Phase 0A — frozen analytic TTK matrix on v07-base (characterization; Phase 4D tightens to [15, 70] s)', () => {
  it('covers 15 bosses × 5 weapons × Lv 1–6 × solo/2P × T0/T5 × K_min/K_peak = 3_600 finite positive cells', () => {
    expect(CELLS).toHaveLength(15 * 5 * 6 * 2 * 2 * 2);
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
        expect(ttkSeconds({ ...base, overhaulK: K_OVERHAUL_PEAK }) / solo).toBeCloseTo(1 / 1.45, 12);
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

  it('documents the HEAD v07-base baseline envelope (solo / T0 / K_min, reference weapon wpn_spread)', () => {
    // Lv 6 solo T0 K_min TTK (s) per boss with the reference weapon — the pre-balance-lock ladder.
    const lv6Reference: Readonly<Record<BossId, number>> = {
      boss_s1_colossus: 17.7,
      boss_s2_dreadnought: 27.1,
      boss_s3_rail_fortress: 37.6,
      boss_s4_twin_leviathan: 42.3,
      boss_s5_cryo_carrier: 53.2,
      boss_s6_otakebi: 64.7,
      boss_c2_gantry: 15.0,
      boss_c3_battleship: 17.3,
      boss_c4_rail_dome: 19.0,
      boss_c5_hover_tank: 17.9,
      boss_c6_super_bomber: 21.3,
      boss_c7_bomber_trio: 22.5,
      boss_c8_carrier: 21.3,
      boss_c9_hovercraft_trio: 24.4,
      boss_c10_mega_fortress: 29.8,
    };
    for (const bossId of ALL_V07_BOSS_IDS) {
      expect(ttkSeconds({ bossId, weaponId: REFERENCE_WEAPON, weaponLevel: 6 }), bossId).toBeCloseTo(lv6Reference[bossId], 1);
    }
    // Core par build (`PAR_BUILD_BY_SECTOR.parWeaponLevel`) with the reference weapon: all 6 cells ≤ 70 s on HEAD.
    const corePar: readonly [number, number][] = [
      [3, 44.6],
      [4, 50.0],
      [5, 49.3],
      [5, 55.4],
      [6, 53.2],
      [6, 64.7],
    ];
    CORE_BOSS_IDS.forEach((bossId, i) => {
      expect(PAR_BUILD_BY_SECTOR[i]!.parWeaponLevel).toBe(corePar[i]![0]);
      const ttk = ttkSeconds({ bossId, weaponId: REFERENCE_WEAPON, weaponLevel: PAR_BUILD_BY_SECTOR[i]!.parWeaponLevel });
      expect(ttk, bossId).toBeCloseTo(corePar[i]![1], 1);
      expect(ttk, bossId).toBeLessThanOrEqual(V07_TTK_BAND_SEC.max);
    });
  });

  it('pins the HEAD full-matrix extremes and band occupancy (outside-band cells are expected until the Phase 4 balance lock)', () => {
    const sorted = [...CELLS].sort((a, b) => a.ttkSec - b.ttkSec);
    const min = sorted[0]!;
    const max = sorted[sorted.length - 1]!;
    // 1_974 / 3_600 analytic cells already sit inside [15, 70] s on HEAD; the rest are the Phase 4 balance workload.
    expect(min.label).toBe('boss_c2_gantry wpn_spread Lv6 coop2p T0 K1.45');
    expect(min.ttkSec).toBeCloseTo(9.33, 2);
    expect(max.label).toBe('boss_s6_otakebi wpn_beam Lv1 solo T5 K1');
    expect(max.ttkSec).toBeCloseTo(659.09, 2);
    expect(CELLS.filter((c) => inBand(c.ttkSec))).toHaveLength(1_974);
    const soloT0Kmin = CELLS.filter((c) => c.input.pilots === 'solo' && c.input.threatRank === 0 && c.input.overhaulK === K_OVERHAUL_MIN);
    expect(soloT0Kmin).toHaveLength(450);
    expect(soloT0Kmin.filter((c) => inBand(c.ttkSec))).toHaveLength(248);
    // Band occupancy can only improve with Overhauls / 2P: K_peak cells are never outside when K_min is inside.
    for (const cell of CELLS) {
      if (cell.input.overhaulK === K_OVERHAUL_PEAK) {
        const minK = ttkSeconds({ ...cell.input, overhaulK: K_OVERHAUL_MIN });
        if (minK <= V07_TTK_BAND_SEC.max) expect(cell.ttkSec).toBeLessThanOrEqual(V07_TTK_BAND_SEC.max);
      }
    }
  });
});
