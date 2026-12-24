/**
 * Fire Sharker v0.7 — Frozen Analytic TTK Envelope Helper (IMPLEMENTATION_PLAN_V0.7.md §2.4).
 *
 *   TTK = HP_boss × M_stage × M_pure × T_threat × C_coop / (DPS_emitted(L) × u_w × K_overhaul)
 *
 * Test-only oracle (floats allowed here, never in `src/sim`). Phase 0 Seat 0A characterizes the
 * `v07-base` envelope with it; Phase 4D tightens the suite to the strict analytic gate over
 * the 640 analytic cells (Overhauls v3, D-076: `(12, 70) s`).
 *
 * Conventions mirrored from `tests/content/budgets.test.ts`:
 *   - `DPS_emitted(L)` = Σ(emitter.damageSub × emitter.count) × (60 / cooldownTicks) / 100 (HP/s),
 *     byte-identical to the frozen `EXPECTED_V06_DPS` table.
 *   - `u_w` live boss uptime: 0.44 for the 100 %-homing Volt-Seeker, 0.31 for ballistic weapons.
 *   - `HP_boss` = core + destructible parts in HP (SubHp / 100), i.e. the v0.5 `[6_800..24_800]` Core
 *     table used by the par-TTK gate.
 */
import { CLASSIC_SECTORS, CLASSIC_SECTOR_ORDER } from '@content/classic';
import type { ClassicBossId } from '@content/classic/classicBosses';
import { ARCADE_PURE_BOSS_HP_BPS } from '@content/draftSchedule';
import { OVERHAUL_BOSS_BAND_MAX_BPS, OVERHAUL_BOSS_BAND_MIN_BPS } from '@content/weaponUpgrades';
import { CONTENT_REGISTRY } from '@content/registry';
import { getThreatRankDef } from '@content/threatRanks';
import {
  resolveSectorDef,
  type BossDef,
  type BossId,
  type CampaignSectorId,
  type ClassicSectorId,
  type ContentRegistry,
  type SectorId,
  type WeaponId,
  type WeaponLevel,
} from '@content/types';
import { BPS_ONE, DMG_SCALE, TICK_HZ } from '@sim/constants';

/** `ARCADE_PURE_BOSS_HP_BPS` (§2.4 Council P0-5 fix): Refit-less Arcade Pure boss HP scale (single source: `@content/draftSchedule`). */
export { ARCADE_PURE_BOSS_HP_BPS };

/* ------------------------------------------------------------------ */
/* Frozen envelope constants (§2.4 / §5.11)                            */
/* ------------------------------------------------------------------ */

/** Strict analytic gate: every one of the 640 cells lands inside this band (seconds; D-076 lowered the floor 15 → 12). */
export const V07_TTK_BAND_SEC = { min: 12, max: 70 } as const;

/** Live boss uptime per weapon (empirically verified by `campaignClear.test.ts`). */
export const WEAPON_UPTIME_FACTOR: Readonly<Record<WeaponId, number>> = {
  wpn_seeker: 0.31,
  wpn_spread: 0.31,
  wpn_flame: 0.25,
  wpn_beam: 0.31,
  wpn_flamer: 0.31,
  wpn_chakram: 0.31,
};

/** Net TTK factor from the 1.8× co-op boss HP pool against two shooters. */
export const COOP_TTK_FACTOR = { solo: 1.0, coop2p: 0.9 } as const;
export type TtkPilotMode = keyof typeof COOP_TTK_FACTOR;

/** Runtime safety rail on the summed Overhaul boss DPS: `17_500 bps` (`1.75×`, D-076). */
export const OVERHAUL_BOSS_BUDGET_BPS = 17_500;
/** No Overhauls (`K = 1.0`): the default of `ttkSeconds`. */
export const K_OVERHAUL_NONE = 1.0;
/**
 * D-077 boss band per legal build: `[1.00×, 1.60×]` in both condition states. The locked gate replaces these with
 * stage-exact `K_min` (floor sums) / `K_peak` (peak sums) of the 45-card catalog.
 */
export const K_OVERHAUL_MIN = overhaulFactorFromBps(OVERHAUL_BOSS_BAND_MIN_BPS);
export const K_OVERHAUL_PEAK = overhaulFactorFromBps(OVERHAUL_BOSS_BAND_MAX_BPS);

/** Peak floor check: 4 bombs × the 3.5 % `bombDamageCapSub` ceiling strip at most 14 % of boss HP. */
export const BOSS_BOMB_CAP_BPS = 350;
export const PEAK_BOMB_COUNT = 4;
export const PEAK_BOMB_CEILING_FRACTION = (PEAK_BOMB_COUNT * BOSS_BOMB_CAP_BPS) / BPS_ONE;

/** v0.6 Lv 1–6 emitted DPS tables (byte-identical to `budgets.test.ts`). */
export const EXPECTED_V06_DPS: Readonly<Record<WeaponId, readonly [number, number, number, number, number, number]>> = {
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

export const ALL_6_WEAPON_IDS: readonly WeaponId[] = ['wpn_spread', 'wpn_flame', 'wpn_beam', 'wpn_seeker', 'wpn_flamer', 'wpn_chakram'];
export const ALL_6_LEVELS: readonly WeaponLevel[] = [1, 2, 3, 4, 5, 6];

/* ------------------------------------------------------------------ */
/* Boss catalogue: 6 Core + 9 Classic                                  */
/* ------------------------------------------------------------------ */

export type CoreBossId = Extract<BossId, `boss_s${number}_${string}`>;

function requireEndBoss(sectorId: string, bossId: BossId | null): BossId {
  if (bossId === null) throw new Error(`sector ${sectorId} must declare an end boss`);
  return bossId;
}

/** Core S1–S6 end bosses in `sectorOrder` (every Core sector owns exactly one boss). */
export const CORE_SECTOR_IDS: readonly SectorId[] = CONTENT_REGISTRY.sectorOrder;
export const CORE_BOSS_IDS: readonly CoreBossId[] = CORE_SECTOR_IDS.map((id) => requireEndBoss(id, CONTENT_REGISTRY.sectors[id].bossId) as CoreBossId);

/**
 * Classic bosses keyed by their stage in `classicSectorOrder`. Stage 1 (`classic_s1`) ships with two
 * mini-bosses and `bossId: null`; C2–C10 own the 9 unique Classic bosses (`boss_c2_gantry`..`boss_c10_mega_fortress`).
 */
export const CLASSIC_BOSS_SECTOR_IDS: readonly ClassicSectorId[] = CLASSIC_SECTOR_ORDER.filter((id) => CLASSIC_SECTORS[id].bossId !== null);
export const CLASSIC_BOSS_IDS: readonly ClassicBossId[] = CLASSIC_BOSS_SECTOR_IDS.map(
  (id) => requireEndBoss(id, CLASSIC_SECTORS[id].bossId) as ClassicBossId,
);
export const ALL_V07_BOSS_IDS: readonly BossId[] = [...CORE_BOSS_IDS, ...CLASSIC_BOSS_IDS];

/** Every stage (Core + Classic) whose end boss the 640-cell envelope iterates, with its `bossHpMultBps`. */
export interface SectorBossCell {
  readonly sectorId: CampaignSectorId;
  readonly bossId: BossId;
  /** `SectorDef.bossHpMultBps` (`10_000` = 1.0× when the stage authors none). */
  readonly bossHpMultBps: number;
}

/** `SectorDef.bossHpMultBps` of `sectorId` (`10_000` = 1.0× when the stage authors none). */
export function sectorBossHpMultBps(registry: ContentRegistry, sectorId: CampaignSectorId): number {
  return resolveSectorDef(registry, sectorId).bossHpMultBps ?? BPS_ONE;
}

/** The Core + Classic end-boss stages (one per `ALL_V07_BOSS_IDS`) with their authored `bossHpMultBps` — the sector axis of the analytic cells. */
export const ALL_V07_SECTOR_BOSS_CELLS: readonly SectorBossCell[] = [
  ...CORE_SECTOR_IDS.map((sectorId) => ({
    sectorId,
    bossId: requireEndBoss(sectorId, CONTENT_REGISTRY.sectors[sectorId].bossId),
    bossHpMultBps: sectorBossHpMultBps(CONTENT_REGISTRY, sectorId),
  })),
  ...CLASSIC_BOSS_SECTOR_IDS.map((sectorId) => ({
    sectorId,
    bossId: requireEndBoss(sectorId, CLASSIC_SECTORS[sectorId].bossId),
    bossHpMultBps: sectorBossHpMultBps(CONTENT_REGISTRY, sectorId),
  })),
];

/* ------------------------------------------------------------------ */
/* Emitted DPS                                                         */
/* ------------------------------------------------------------------ */

/** Analytic emitted DPS (HP/s) of a weapon tier: Σ(damageSub × count) × (60 / cooldownTicks) / 100. */
export function emittedDpsHpPerSec(weaponId: WeaponId, level: WeaponLevel): number {
  const tier = CONTENT_REGISTRY.weapons[weaponId].tiers[level - 1]!;
  let perVolleySub = 0;
  for (const emitter of tier.emitters) perVolleySub += emitter.damageSub * emitter.count;
  return (perVolleySub * TICK_HZ) / tier.cooldownTicks / DMG_SCALE;
}

export function uptimeFactorFor(weaponId: WeaponId): number {
  return WEAPON_UPTIME_FACTOR[weaponId];
}

/* ------------------------------------------------------------------ */
/* Boss effective HP (core armor aware)                                */
/* ------------------------------------------------------------------ */

export interface BossHpBreakdown {
  readonly bossId: BossId;
  /** Σ core `maxHpSub` (SubHp); equals `BossDef.maxHpSub` (the core-only pool) on `v07-base`. */
  readonly coreHpSub: number;
  /** Σ non-core (turret / hardpoint) `maxHpSub` (SubHp). */
  readonly partsHpSub: number;
  /** core + parts (SubHp): the `budgets.test.ts` par-TTK HP (`6_800..24_800` HP on Core). */
  readonly totalHpSub: number;
  /**
   * `snapshotBossArmorAtTickStart`: a core takes only `coreArmorMultBps` (25 %) damage while any
   * same-`armorGroup` non-core part stands. `parts_destroyed` bosses (S6 Otakebi) only unfold their
   * core after every part is gone, so their core is never armored in a legal fight.
   */
  readonly coreArmoredWhilePartsLive: boolean;
}

export type CoreArmorMode = 'unarmored' | 'armored';

export function coreArmoredWhilePartsLive(def: BossDef): boolean {
  if (def.phaseTrigger === 'parts_destroyed') return false;
  for (const core of def.parts) {
    if (core.role !== 'core') continue;
    const corePhase = core.activeFromPhase ?? 0;
    for (const part of def.parts) {
      if (part.role === 'core' || part.armorGroup !== core.armorGroup) continue;
      if ((part.activeFromPhase ?? 0) > corePhase) continue;
      return true;
    }
  }
  return false;
}

export function bossHpBreakdown(bossId: BossId): BossHpBreakdown {
  const def: BossDef = CONTENT_REGISTRY.bosses[bossId];
  let coreHpSub = 0;
  let partsHpSub = 0;
  for (const part of def.parts) {
    if (part.role === 'core') coreHpSub += part.maxHpSub;
    else partsHpSub += part.maxHpSub;
  }
  return {
    bossId,
    coreHpSub,
    partsHpSub,
    totalHpSub: coreHpSub + partsHpSub,
    coreArmoredWhilePartsLive: coreArmoredWhilePartsLive(def),
  };
}

/**
 * Solo effective boss HP in HP (SubHp / 100) before stage / Arcade Pure / Threat scaling.
 * `'armored'` charges the core at `BPS_ONE / coreArmorMultBps` (×4) while its same-group parts stand.
 */
export function bossSoloEffectiveHp(bossId: BossId, coreArmor: CoreArmorMode = 'unarmored'): number {
  const def: BossDef = CONTENT_REGISTRY.bosses[bossId];
  const breakdown = bossHpBreakdown(bossId);
  const armored = coreArmor === 'armored' && breakdown.coreArmoredWhilePartsLive;
  const coreSub = armored ? (breakdown.coreHpSub * BPS_ONE) / def.coreArmorMultBps : breakdown.coreHpSub;
  return (breakdown.partsHpSub + coreSub) / DMG_SCALE;
}

/** Worst-case analytic HP multiplier a `coreArmorMultBps` core imposes while armored (×4 on `v07-base`). */
export function coreArmorHpMultiplier(def: BossDef): number {
  return BPS_ONE / def.coreArmorMultBps;
}

/* ------------------------------------------------------------------ */
/* Frozen analytic TTK                                                 */
/* ------------------------------------------------------------------ */

export interface TtkInput {
  readonly bossId: BossId;
  readonly weaponId: WeaponId;
  readonly weaponLevel: WeaponLevel;
  /** `SectorDef.bossHpMultBps` of the stage (`sectorBossHpMultBps`; `10_000` = 1.0× when unauthored). */
  readonly stageHpMultBps?: number;
  /** `ARCADE_PURE_BOSS_HP_BPS` when `rules.arcadePure`. */
  readonly arcadePure?: boolean;
  readonly threatRank?: number;
  readonly pilots?: TtkPilotMode;
  /** `1 + Σ bossFloorDeltaBps` (or `Σ bossPeakDeltaBps`) of the picked Overhauls (`K_OVERHAUL_NONE` = 1.0 = no Overhauls; band `[1.00, 1.60]`). */
  readonly overhaulK?: number;
  readonly coreArmor?: CoreArmorMode;
}

/** Converts a summed Overhaul boss-DPS budget expressed in total bps (`10_000` = 1.0×, `16_000` = 1.60×) into `K_overhaul`. */
export function overhaulFactorFromBps(totalBossDpsBps: number): number {
  return totalBossDpsBps / BPS_ONE;
}

/** Peak-build floor: bombs remove at most `PEAK_BOMB_CEILING_FRACTION` of the fight's duration. */
export function ttkWithPeakBombCeiling(ttkSec: number): number {
  return ttkSec * (1 - PEAK_BOMB_CEILING_FRACTION);
}

/** TTK in seconds. */
export function ttkSeconds(input: TtkInput): number {
  const hp = bossSoloEffectiveHp(input.bossId, input.coreArmor ?? 'unarmored');
  const mStage = (input.stageHpMultBps ?? BPS_ONE) / BPS_ONE;
  const mPure = input.arcadePure === true ? ARCADE_PURE_BOSS_HP_BPS / BPS_ONE : 1;
  const tThreat = getThreatRankDef(input.threatRank ?? 0).bossHpBps / BPS_ONE;
  const cCoop = COOP_TTK_FACTOR[input.pilots ?? 'solo'];
  const dps = emittedDpsHpPerSec(input.weaponId, input.weaponLevel);
  const uW = uptimeFactorFor(input.weaponId);
  const kOverhaul = input.overhaulK ?? K_OVERHAUL_NONE;
  return (hp * mStage * mPure * tThreat * cCoop) / (dps * uW * kOverhaul);
}
