import type { PointBlankHazardDef, SpawnEventDef } from '../types';

export const STANDARD_POINT_BLANK_HAZARD: PointBlankHazardDef = {
  triggerRadiusFx: 9_728,
  warningRadiusFx: 9_728,
  burnRadiusFx: 6_144,
  warningTicks: 45,
  burnTicks: 30,
  orbCount: 8,
  orbDamageSub: 100,
  orbSpeedFx: 512,
  cooldownTicks: 120,
  grazeEligible: false,
};

/** Recovery power carrier (C10 has two). */
export function powerBlimp(atTick: number, xFracBps: number): SpawnEventDef {
  return {
    atTick,
    enemyId: 'enemy_red_blimp',
    count: 1,
    spacingTicks: 0,
    xFracBps,
    xStepBps: 0,
    entryOffsetFx: 4_096,
    hpScaleBps: 10_000,
    path: 'hover_then_leave',
    guaranteedDrop: 'power',
  };
}
