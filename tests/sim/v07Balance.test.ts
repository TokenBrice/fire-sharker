import { describe, expect, it } from 'vitest';
import { resolveKitAtPar } from '@content/doctrineKits';
import { CONTENT_REGISTRY } from '@content/registry';
import { getWeaponTier, resolveSectorDef, type BossId, type CampaignSectorId, type WeaponId, type WeaponLevel } from '@content/types';
import { DEFAULT_BOSS_HP_MULT_BPS } from '@sim/constants';
import { fxFromInt, scaleBps } from '@sim/math/fixed';
import { allocEnemy, allocPlayerShot } from '@sim/state/pools';
import { createWorldState } from '@sim/state/world';
import { spawnBoss } from '@sim/systems/boss';
import { WEAPON_BEHAVIORS, type WeaponBehaviorHandler } from '@sim/systems/weapons/index';
import { overhaulBossHitScaleBps, overhaulBossPeakTargetBps } from '@sim/systems/weapons/shared';
import { popcount } from './bots/botMath';
import { runCampaignBot } from './bots/campaignBots';
import { KIT_BY_WEAPON, parBuildForSector } from './helpers/parBuild';
import { createV07WorldInit, createWorldFromV07Init, QUIET_SECTOR_1 } from './helpers/worldInit';
import {
  CLASSIC_BOSS_STAGES,
  CONDITION_STATES,
  CORE_STAGES,
  DPS_LEVEL,
  DPS_RATIO_MAX,
  DPS_RATIO_MIN,
  LIVE_BOSS_MAX_TICKS,
  LIVE_BOSS_MIN_TICKS,
  LIVE_BOSS_WALL_MAX_TICKS,
  LIVE_SEED,
  bossSegmentIndexOf,
  campaignIndexOf,
  measureBossPartDamage,
} from './v07BalanceHarness';

/* ------------------------------------------------------------------ */
/* 2. Boss Practice Gate                                               */
/* ------------------------------------------------------------------ */

const PRACTICE_CASES: readonly { readonly sectorId: CampaignSectorId; readonly bossId: BossId; readonly weaponId: WeaponId }[] = [
  { sectorId: 'sec_3_foundry_rail', bossId: 'boss_s3_rail_fortress', weaponId: 'wpn_beam' },
  { sectorId: 'sec_6_sky_citadel', bossId: 'boss_s6_otakebi', weaponId: 'wpn_spread' },
  { sectorId: 'classic_s5', bossId: 'boss_c5_hover_tank', weaponId: 'wpn_flamer' },
  { sectorId: 'classic_s10', bossId: 'boss_c10_mega_fortress', weaponId: 'wpn_seeker' },
  { sectorId: 'sec_4_scorched_dune', bossId: 'boss_s4_twin_leviathan', weaponId: 'wpn_chakram' },
];

function homeStageMultBps(bossId: BossId): number {
  for (const id of [...CORE_STAGES, ...CLASSIC_BOSS_STAGES]) {
    const def = resolveSectorDef(CONTENT_REGISTRY, id);
    if (def.bossId === bossId) return def.bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
  }
  throw new Error(`no home stage for ${bossId}`);
}

describe('v0.7 Phase 4D — Boss Practice Gate (canonical bossHpMultBps, Doctrine Kit at tick 0, 0 timeouts)', () => {
  it.each(PRACTICE_CASES)('$bossId Boss Practice ($weaponId kit): home-stage multiplier, 0 tick-0 modals, clean clear', ({ sectorId, bossId, weaponId }) => {
    const kit = KIT_BY_WEAPON[weaponId];
    const sectorIndex = campaignIndexOf(sectorId);
    // Sim kit injection resolves par by campaign index into the shared `parBuildBySector` table.
    const injectedPar = CONTENT_REGISTRY.draftSchedule.parBuildBySector[Math.min(sectorIndex, CONTENT_REGISTRY.draftSchedule.parBuildBySector.length - 1)]!;
    const startWeaponLevel = parBuildForSector(sectorId).parWeaponLevel as WeaponLevel;
    const opts = {
      seed: LIVE_SEED,
      sectorId,
      weapons: [weaponId, null] as const,
      startWeaponLevel,
      runKind: 'boss_practice' as const,
      doctrineKits: [kit, null] as const,
      rules: { startSegmentIndex: bossSegmentIndexOf(sectorId), practiceBossId: bossId },
    };
    const tick0 = createWorldFromV07Init(createV07WorldInit(opts));
    expect(tick0.rules.runKind).toBe('boss_practice');
    expect(tick0.phase, '0 tick-0 modals').toBe('Playing');
    expect(tick0.refitOffer.active, '0 tick-0 modals').toBe(false);
    expect(tick0.players[0].weaponLevel).toBe(startWeaponLevel);
    const expectedKit = resolveKitAtPar(kit, injectedPar.parOverhaulCount, tick0.players[0].modules.length);
    expect(tick0.players[0].upgradeMask, 'kit Overhauls injected at tick 0').toBe(expectedKit.upgradeMask);
    expect(popcount(tick0.players[0].upgradeMask)).toBe(injectedPar.parOverhaulCount);
    expect(tick0.players[0].modules, 'kit Modules injected at tick 0').toEqual(expectedKit.modules);

    // The live spawn resolves the multiplier from the boss's canonical home stage.
    const mult = homeStageMultBps(bossId);
    const def = CONTENT_REGISTRY.bosses[bossId];
    spawnBoss(tick0, bossId, CONTENT_REGISTRY);
    expect(tick0.boss.coreMaxHpSub, `${bossId} core HP × ${mult}`).toBe(scaleBps(def.maxHpSub, mult));
    expect(tick0.boss.bombDamageCapSub, `${bossId} bomb cap × ${mult}`).toBe(scaleBps(def.bombDamageCapSub, mult));

    const res = runCampaignBot({
      style: 'baseline',
      seed: LIVE_SEED,
      startSectorId: sectorId,
      maxSectorIndex: sectorIndex,
      p1WeaponId: weaponId,
      startWeaponLevel,
      doctrineKits: [kit, null],
      rules: { ...opts.rules, runKind: 'boss_practice' },
      maxTicks: 12_000,
    });
    const s = res.sectors[0]!;
    const liveTicks = s.bossTicks - s.bossHitStopTicks;
    const label = `${bossId} practice live=${liveTicks}t wall=${s.bossTicks}t hitStop=${s.bossHitStopTicks}t`;
    expect(res.world.boss.bossId, label).toBe(bossId);
    expect(s.bossTimedOut, `${label} zero timeout`).toBe(false);
    expect(s.bossDefeated, `${label} defeated`).toBe(true);
    expect(res.world.phase, label).toBe('Victory');
    expect(liveTicks, `${label} live encounter`).toBeGreaterThanOrEqual(LIVE_BOSS_MIN_TICKS);
    expect(liveTicks, `${label} live encounter`).toBeLessThanOrEqual(LIVE_BOSS_MAX_TICKS);
    expect(s.bossTicks, `${label} wall-clock cap`).toBeLessThanOrEqual(LIVE_BOSS_WALL_MAX_TICKS);
    // Boss Practice never opens a Refit Bay and never banks campaign rewards.
    expect(res.draftCommands, `${label} 0 modals`).toEqual([]);
    expect(res.world.economy.bankedRewards.clearedBossIds, label).toEqual([]);
    expect(res.world.economy.trueClear, label).toBe(false);
  }, 120_000);

  it('Boss Practice away from the home stage still resolves the canonical multiplier (S6 Otakebi inside S1; C10 inside C2)', () => {
    for (const [arena, bossId] of [
      ['sec_1_emerald_foothills', 'boss_s6_otakebi'],
      ['classic_s2', 'boss_c10_mega_fortress'],
    ] as const) {
      const world = createWorldFromV07Init(
        createV07WorldInit({ seed: LIVE_SEED, sectorId: arena, weapons: ['wpn_spread', null], runKind: 'boss_practice', rules: { practiceBossId: bossId } }),
      );
      const arenaMult = resolveSectorDef(CONTENT_REGISTRY, arena).bossHpMultBps ?? DEFAULT_BOSS_HP_MULT_BPS;
      const homeMult = homeStageMultBps(bossId);
      expect(homeMult, `${bossId} home differs from arena ${arena}`).not.toBe(arenaMult);
      spawnBoss(world, bossId, CONTENT_REGISTRY);
      const def = CONTENT_REGISTRY.bosses[bossId];
      expect(world.boss.coreMaxHpSub, bossId).toBe(scaleBps(def.maxHpSub, homeMult));
      expect(world.boss.bombDamageCapSub, bossId).toBe(scaleBps(def.bombDamageCapSub, homeMult));
    }
  });
});

it('D-076 credits focused convergence at 200 px without inflating a clip or reducing point-blank damage', () => {
  const world = createWorldState(createV07WorldInit({ seed: 42, sectorId: QUIET_SECTOR_1.id }));
  const p = world.players[0];
  const shot = world.pools.playerShots[allocPlayerShot(world)]!;
  shot.weaponId = 'wpn_spread';
  shot.weaponLevel = DPS_LEVEL;
  shot.upgradeMask = 1;
  shot.originX = p.x;
  shot.originY = p.y;
  const part = world.pools.enemies[allocEnemy(world)]!;
  part.x = p.x;
  part.y = p.y - fxFromInt(200);
  const cards = CONTENT_REGISTRY.weaponUpgrades;
  const focus = cards.wu_spread_buckshot_1;
  const tables = {
    ...CONTENT_REGISTRY,
    weaponUpgrades: { ...cards, wu_spread_buckshot_1: { ...focus, params: { ...focus.params, convergeRefBps: 7_000 } } },
  };
  const tier = getWeaponTier(tables.weapons.wpn_spread, DPS_LEVEL);
  const full = tier.emitters.reduce((sum, em) => sum + em.damageSub * em.count, 0);
  const handler: WeaponBehaviorHandler = {
    ...WEAPON_BEHAVIORS.wpn_spread,
    bossVolleyExpectation(_tables, _tier, _level, mask, geo) {
      // A 40% bare hit becomes a full volley on axis, or a 50% clip off axis. Up close (<= 60 px) the bare fan lands 90%.
      if (mask !== 0) return full * (geo.tx === geo.cx ? 10_000 : 5_000);
      return full * (geo.cy - geo.ty <= fxFromInt(60) ? 9_000 : 4_000);
    },
  };
  const target = overhaulBossPeakTargetBps(tables, shot.weaponId, shot.upgradeMask);
  const scale = (focused: boolean) => overhaulBossHitScaleBps(tables, handler, p, shot, part, focused);
  expect(scale(false)).toBe(scaleBps(target, 4_000));
  expect(scale(true)).toBe(scaleBps(target, 7_000));
  part.x += fxFromInt(25);
  expect(scale(true)).toBe(target);
  part.x = p.x;
  part.y = p.y - fxFromInt(20);
  expect(scale(true)).toBe(scaleBps(target, 9_000));
});

describe('v0.7 Phase 4D — Empirical 72-Build Boss-DPS Gate (floor and peak)', () => {
  it('D-076 convergence stays <= 1.60× close bare across real small boss part radii {9, 12, 16, 20} px', () => {
    const cases: readonly (readonly [WeaponId, number])[] = [
      ['wpn_spread', 0b000011111],
      ['wpn_flamer', 0b111000011],
      ['wpn_flamer', 0b000011111],
      ['wpn_flame', 0b000011111],
      ['wpn_seeker', 0b000011111],
      ['wpn_chakram', 0b000011111],
    ];
    for (const [weaponId, mask] of cases) {
      for (const radiusPx of [9, 12, 16, 20] as const) {
        const closeBare = measureBossPartDamage(weaponId, 0, 60, true, 10_000, 0, radiusPx);
        expect(closeBare, `${weaponId} r=${radiusPx} closeBare`).toBeGreaterThan(0);
        for (const distPx of [60, 140] as const) {
          const bare = distPx === 60 ? closeBare : measureBossPartDamage(weaponId, 0, distPx, true, 10_000, 0, radiusPx);
          const dmg = measureBossPartDamage(weaponId, mask, distPx, true, 10_000, 0, radiusPx);
          const label = `${weaponId} 0b${mask.toString(2).padStart(9, '0')} r=${radiusPx}px @${distPx}px FOCUS peak`;
          expect(dmg / bare, `${label} ratio ${(dmg / bare).toFixed(3)}`).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
          expect(dmg / closeBare, `${label} upper ${(dmg / closeBare).toFixed(3)}`).toBeLessThanOrEqual(DPS_RATIO_MAX);
        }
      }
    }
  }, 120_000);
});

describe('Overhaul boss calibration at the fringe of reach (D-076: E(0) = 0 must not drop fire-time cost normalisation)', () => {
  // The analytic lane test calls the bare volley a miss while the real volley grazes the part at the edge of its reach:
  // the build must still realize [1.00×, 1.60×] of the bare plane there, floor and peak.
  const FRINGE_CELLS: readonly { readonly label: string; readonly weaponId: WeaponId; readonly mask: number; readonly distPx: number; readonly dxPx: number }[] = [
    { label: 'Bastion BREACH I–III', weaponId: 'wpn_flame', mask: 0b000_000_111, distPx: 180, dxPx: 72 },
    { label: 'Bastion BREACH I–III + BASTION I–II', weaponId: 'wpn_flame', mask: 0b011_000_111, distPx: 180, dxPx: 72 },
    { label: 'Bastion BREACH I–II + BASTION I–III', weaponId: 'wpn_flame', mask: 0b111_000_011, distPx: 180, dxPx: 72 },
  ];

  it.each(FRINGE_CELLS)('$label unfocused, part @$distPx px / $dxPx px off-axis: floor and peak inside the band', ({ weaponId, mask, distPx, dxPx }) => {
    const bare = measureBossPartDamage(weaponId, 0, distPx, false, 10_000, dxPx);
    expect(bare, 'the bare plane reaches the part').toBeGreaterThan(0);
    for (const [state, conditionBps] of CONDITION_STATES) {
      const dmg = measureBossPartDamage(weaponId, mask, distPx, false, conditionBps, dxPx);
      const ratio = dmg / bare;
      const label = `${weaponId} 0b${mask.toString(2)} @${distPx}px dx${dxPx} ${state} ratio ${ratio.toFixed(3)}`;
      expect(dmg, `${label}: the build reaches the part`).toBeGreaterThan(0);
      expect(ratio, label).toBeGreaterThanOrEqual(DPS_RATIO_MIN);
      expect(ratio, label).toBeLessThanOrEqual(DPS_RATIO_MAX);
    }
  }, 60_000);
});
