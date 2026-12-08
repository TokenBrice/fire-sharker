// Fire Sharker v0.6 — Unique Classic 10-Stage Campaign Bosses (Stages 2–10; Stage 1 has 2 mini-bosses & no end boss).
// Initial foundation scaffold — full authentic 68K attack phases & tuning authored in Wave 1 Seat 3.
import {
  BOSS_CORE_ARMOR_MULT_BPS,
  COOP_BOSS_HP_SCALE_BPS,
  ENEMY_BULLET_MED_FX,
  ENEMY_BULLET_SLOW_FX,
  SECTOR1_BOSS_TIMEOUT_TICKS,
} from '../../sim/constants';
import type { BossDef, BossId, BossPartId } from '../types';

export type ClassicBossId =
  | 'boss_c2_gantry'
  | 'boss_c3_battleship'
  | 'boss_c4_rail_dome'
  | 'boss_c5_hover_tank'
  | 'boss_c6_super_bomber'
  | 'boss_c7_bomber_trio'
  | 'boss_c8_carrier'
  | 'boss_c9_hovercraft_trio'
  | 'boss_c10_mega_fortress';

function makeClassicBossScaffold(
  id: ClassicBossId,
  coreId: BossPartId,
  layer: 'ground' | 'air',
  maxHpSub: number,
): BossDef {
  return {
    id,
    layer,
    maxHpSub,
    coopHpScaleBps: COOP_BOSS_HP_SCALE_BPS,
    coreArmorMultBps: BOSS_CORE_ARMOR_MULT_BPS,
    timeoutTicks: SECTOR1_BOSS_TIMEOUT_TICKS,
    bombDamageCapSub: Math.trunc((maxHpSub * 35) / 1_000),
    extendOnDefeat: false,
    motion: { kind: 'patrol_sine', amplitudeFx: 12_288, periodTicks: 480 },
    phaseTrigger: 'core_hp',
    entrySpeedFx: 384,
    hoverYFx: 23_040,
    contactDamageSub: 250,
    parts: [
      {
        id: coreId,
        role: 'core',
        armorGroup: 0,
        maxHpSub,
        armorBps: 0,
        hitboxRadiusFx: 4_608,
        offsetXFx: 0,
        offsetYFx: 0,
        contactDamageSub: 250,
        salvageReward: 12,
        fragmentProgress: 50,
        capacitorValue: 40_000,
        attacks: [],
      },
    ],
    phases: [
      {
        hpThresholdBps: 10_000,
        coreAttacks: [
          {
            pattern: 'aimed',
            cooldownTicks: 90,
            firstShotDelayTicks: 45,
            rangeFx: 92_160,
            bulletShape: 'orb',
            bulletDamageSub: 100,
            bulletSpeedFx: ENEMY_BULLET_MED_FX,
            bulletCount: 5,
            spreadAng: 192,
            bulletRadiusFx: 512,
            grazeEligible: true,
          },
          {
            pattern: 'radial',
            cooldownTicks: 150,
            firstShotDelayTicks: 90,
            rangeFx: 92_160,
            bulletShape: 'diamond',
            bulletDamageSub: 100,
            bulletSpeedFx: ENEMY_BULLET_SLOW_FX,
            bulletCount: 8,
            spreadAng: 1_024,
            bulletRadiusFx: 448,
            grazeEligible: true,
          },
        ],
        activePartIds: [coreId],
        spawnEvents: [],
      },
    ],
    pointBlankHazard: null,
    salvageReward: 16,
    timeoutSalvageReward: 8,
    firstClearBlueprintId: 'bp_mod_shield_graze_siphon',
    duplicateBlueprintSalvage: 16,
    fullDismantleBonusSalvage: 8,
    fullDismantleFragmentProgress: 50,
    phaseAddSalvageCap: 4,
  };
}

export const CLASSIC_BOSSES: Readonly<Record<ClassicBossId, BossDef>> = {
  boss_c2_gantry: makeClassicBossScaffold('boss_c2_gantry', 'boss_c2_gantry_core', 'ground', 520_000),
  boss_c3_battleship: makeClassicBossScaffold('boss_c3_battleship', 'boss_c3_battleship_core', 'ground', 640_000),
  boss_c4_rail_dome: makeClassicBossScaffold('boss_c4_rail_dome', 'boss_c4_rail_dome_core', 'ground', 760_000),
  boss_c5_hover_tank: makeClassicBossScaffold('boss_c5_hover_tank', 'boss_c5_hover_tank_core', 'ground', 880_000),
  boss_c6_super_bomber: makeClassicBossScaffold('boss_c6_super_bomber', 'boss_c6_super_bomber_core', 'air', 1_000_000),
  boss_c7_bomber_trio: makeClassicBossScaffold('boss_c7_bomber_trio', 'boss_c7_bomber_trio_core', 'air', 1_120_000),
  boss_c8_carrier: makeClassicBossScaffold('boss_c8_carrier', 'boss_c8_carrier_core', 'ground', 1_240_000),
  boss_c9_hovercraft_trio: makeClassicBossScaffold('boss_c9_hovercraft_trio', 'boss_c9_hovercraft_trio_core', 'ground', 1_360_000),
  boss_c10_mega_fortress: makeClassicBossScaffold('boss_c10_mega_fortress', 'boss_c10_mega_fortress_core', 'ground', 1_600_000),
};

export function isClassicBossId(id: BossId): id is ClassicBossId {
  return id in CLASSIC_BOSSES;
}
