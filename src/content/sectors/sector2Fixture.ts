// Fire Sharker v0.1 — Sector 2 synthetic test fixture.
//
// Deliberately tiny (one 300t fixed set piece, no boss) so 2-sector checkpoint,
// mid-sector abort and 0-life sit-out -> Sector 2 emergency redeploy tests stay
// fast and deterministic.
import { SCROLL_BASE_FX } from '../../sim/constants';
import type { SectorDef } from '../types';

export type TestFixtureSectorId = 'sec_2_test_fixture';

export const SECTOR_2_FIXTURE: Omit<SectorDef, 'id'> & { readonly id: TestFixtureSectorId } = {
  id: 'sec_2_test_fixture',
  index: 1,
  actIndex: 1,
  actSalvageBps: 10_000,
  trackId: 'bgm_sector2',
  bossTrackId: 'bgm_boss_act',
  techTier: 1,
  bossId: null,
  clearNoHitBonusSalvage: 40,
  clearXpReward: 80,
  segments: [
    {
      kind: 'fixed_set_piece',
      index: 0,
      durationTicks: 300,
      scrollSpeedFx: SCROLL_BASE_FX,
      events: [
        { atTick: 30, enemyId: 'enemy_scout_fighter', count: 2, spacingTicks: 40,
          xFracBps: 3_000, xStepBps: 4_000, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'sine' },
        { atTick: 60, enemyId: 'enemy_flank_interceptor', count: 1, spacingTicks: 0,
          xFracBps: 1_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000,
          path: 'straight', coopOnly: true },
        { atTick: 90, enemyId: 'enemy_light_tank', count: 1, spacingTicks: 0,
          xFracBps: 5_000, xStepBps: 0, entryOffsetFx: 0, hpScaleBps: 10_000, path: 'scroll_ground' },
        { atTick: 150, enemyId: 'enemy_scout_fighter', count: 1, spacingTicks: 0,
          xFracBps: 7_000, xStepBps: 0, entryOffsetFx: 2_560, hpScaleBps: 10_000, path: 'dive' },
      ],
    },
  ],
};
