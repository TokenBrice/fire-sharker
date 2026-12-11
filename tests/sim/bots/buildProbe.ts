/** Independent five-pick launches for the flight review. No drafts or resources carry across cases. */
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { CONTENT_HASH, CONTENT_REGISTRY } from '@content/registry';
import { resolveSectorDef, type CampaignSectorId, type WeaponId } from '@content/types';
import {
  familyRank, isLegalUpgradeMask, MAX_OVERHAUL_PICKS, UPGRADE_MASK_ALL, upgradeCount,
} from '@content/weaponUpgrades';
import { BPS_ONE, FX_SCALE, PLAYER_MAX_Y_FX, PLAYER_MIN_Y_FX, SIM_SCHEMA_VERSION, TICK_HZ } from '@sim/constants';
import { INPUT_BIT } from '@sim/state/world';
import { WEAPON_BEHAVIORS } from '@sim/systems/weapons/index';
import { ALL_PRESETS, ALL_WEAPONS, runHumanTelemetry } from './balanceHarness';
import { gateSeeds } from './humanGates';
import type { HumanRunOptions } from './humanBots';

const masks = Array.from({ length: UPGRADE_MASK_ALL + 1 }, (_, mask) => mask)
  .filter(mask => isLegalUpgradeMask(mask) && upgradeCount(mask) === MAX_OVERHAUL_PICKS);

export const catalog = {
  stages: [...CONTENT_REGISTRY.sectorOrder, ...CLASSIC_SECTOR_ORDER].map(stage => {
    const def = resolveSectorDef(CONTENT_REGISTRY, stage);
    return { stage, boss: def.bossId, bossSegment: def.segments.findIndex(segment => segment.kind === 'boss') };
  }),
  planes: ALL_WEAPONS, masks, presets: ALL_PRESETS, starts: ['boss', 'stage'] as const,
  fire: ['ordinary', 'continuous'] as const, minY: PLAYER_MIN_Y_FX / FX_SCALE, maxY: PLAYER_MAX_Y_FX / FX_SCALE,
};

export const defaults = {
  stage: 'sec_6_sky_citadel', start: 'boss', preset: 'average', planes: ALL_WEAPONS, masks,
  seeds: gateSeeds(6), y: [272, 190], fire: catalog.fire, ticks: 18_000,
} as const;

interface Schedule {
  stage: CampaignSectorId;
  start: typeof catalog.starts[number];
  preset: HumanRunOptions['preset'];
  planes: readonly WeaponId[];
  masks: readonly number[];
  seeds: readonly number[];
  y: readonly number[];
  fire: readonly NonNullable<HumanRunOptions['firePolicy']>[];
  ticks: number;
}

export function* buildSchedule(options: Schedule = defaults) {
  const { stage, start, preset, ticks } = options;
  const segment = start === 'boss' ? catalog.stages.find(s => s.stage === stage)!.bossSegment : 0;
  if (segment < 0) throw new Error(`${stage} has no boss segment`);
  for (const weapon of options.planes) {
    for (const firePolicy of options.fire) {
      for (const y of options.y) {
        for (const mask of options.masks) {
          for (const seed of options.seeds) {
            yield { stage, start, segment, preset, weapon, mask, seed, y, firePolicy, maxTicks: ticks };
          }
        }
      }
    }
  }
}

type ProbeCase = ReturnType<typeof buildSchedule> extends Generator<infer T> ? T : never;

/**
 * Observe the live calibration before damage, then count it only on a damaging impact. Closed shutters and
 * budget clinks can emit enemy_hit, while one piercing shot can hit several parts. Use the same synchronous,
 * finally-restored handler seam as v07Balance. No state or extra condition evaluation enters the simulation.
 */
export function runBuildProbe(c: ProbeCase) {
  const { weapon, mask, seed, stage, segment, firePolicy, preset, maxTicks } = c;
  const handler = WEAPON_BEHAVIORS[weapon];
  const { fire, bossConditionBps, onShotHit } = handler;
  let volleys = 0;
  const connected = new Set<number>();
  let hits = 0;
  let bossHits = 0;
  let focusedHits = 0;
  let conditionSamples = 0;
  let conditionSum = 0;
  let peakHits = 0;
  let conditionHitTicks = 0;
  let lastConditionTick = -1;
  let condition = 0;
  let conditionShot = -1;
  let conditionPart = -1;
  let conditionTick = -1;
  let activeTicks = 0;
  let fireTicks = 0;
  let focusTicks = 0;
  let moveInputTicks = 0;

  handler.fire = function (...args) {
    volleys++;
    fire.apply(this, args);
  };
  if (bossConditionBps) {
    handler.bossConditionBps = function (ctx, pilot, shot, part) {
      condition = bossConditionBps.call(this, ctx, pilot, shot, part);
      conditionShot = shot.uid;
      conditionPart = part.uid;
      conditionTick = ctx.world.tick;
      return condition;
    };
  }
  handler.onShotHit = function (ctx, pilot, shot, enemy, damage) {
    if (damage > 0 && !shot.isBombShrapnel) {
      connected.add(shot.uid);
      hits++;
      if (shot.firedFocused) focusedHits++;
      if (enemy.bossPartId !== null) {
        bossHits++;
        // The runtime skips condition evaluation for flat builds (floor == peak).
        if (conditionTick === ctx.world.tick && conditionShot === shot.uid && conditionPart === enemy.uid) {
          const bps = Math.max(0, Math.min(BPS_ONE, condition));
          conditionSamples++;
          conditionSum += bps;
          if (bps === BPS_ONE) peakHits++;
          if (bps > 0 && lastConditionTick !== ctx.world.tick) {
            conditionHitTicks++;
            lastConditionTick = ctx.world.tick;
          }
        }
      }
    }
    onShotHit.call(this, ctx, pilot, shot, enemy, damage);
  };
  try {
    const run = runHumanTelemetry({
      preset, seed, p1WeaponId: weapon, startSectorId: stage, startSegmentIndex: segment, firePolicy, maxTicks,
      paramsOverride: { holdYFx: c.y * FX_SCALE }, threatRank: 0,
      practiceSnapshot: [{ weaponId: weapon, weaponLevel: 6, upgradeMask: mask, modules: [] }, null],
    }, (world, input) => {
      const p = world.players[0];
      if (world.tick === 0 && (p.weaponId !== weapon || p.upgradeMask !== mask || p.weaponLevel !== 6 || p.modules.length !== 0)) {
        throw new Error(`Unexpected launch build for ${weapon} mask ${mask}`);
      }
      // Include boss entry and dodges. Exclude hit stop, the victory flyoff and time spent down.
      if (world.hitStopTicks || world.timeline.sectorClearInvuln || world.timeline.takeoffTicksRemaining > 0) return;
      if (!p.active || p.status !== 'Alive') return;
      if (c.start === 'boss' && !world.boss.active) return;
      activeTicks++;
      if (input & INPUT_BIT.FIRE) fireTicks++;
      if (input & INPUT_BIT.FOCUS) focusTicks++;
      if (input & (INPUT_BIT.UP | INPUT_BIT.DOWN | INPUT_BIT.LEFT | INPUT_BIT.RIGHT)) moveInputTicks++;
    });
    const s = run.stages[0]!;
    if (c.start === 'boss' && s.bossSpawned &&
        (s.bossArrivalWeaponLevel !== 6 || s.bossArrivalOverhauls !== MAX_OVERHAUL_PICKS || s.bossArrivalModules !== 0)) {
      throw new Error(`Unexpected boss arrival for ${weapon} mask ${mask}`);
    }
    return {
      probeFormat: 1, simSchemaVersion: SIM_SCHEMA_VERSION, contentHash: CONTENT_HASH, ...c,
      ranks: [familyRank(0, mask), familyRank(1, mask), familyRank(2, mask)],
      threat: 0, level: s.arrivalWeaponLevel, overhauls: s.arrivalOverhauls, modules: s.arrivalModules,
      lives: s.arrivalLives, bombs: s.arrivalBombs, boss: s.bossId, bossSpawned: s.bossSpawned,
      bossLevel: s.bossSpawned ? s.bossArrivalWeaponLevel : null, bossModules: s.bossSpawned ? s.bossArrivalModules : null,
      outcome: s.bossTimedOut ? 'boss_timeout' : run.outcome === 'Victory' ? 'clear' : run.outcome === 'GameOver' ? 'death' : 'cap',
      ticks: run.totalTicks, bossDefeated: s.bossDefeated, bossTimedOut: s.bossTimedOut, bossFightTicks: s.bossFightTicks,
      winSeconds: run.outcome === 'Victory' && s.bossDefeated && !s.bossTimedOut ? s.bossFightTicks / TICK_HZ : null,
      deaths: run.totalDeaths, bossDeaths: s.bossDeaths, shatters: run.totalShatters, bombsUsed: run.totalBombsUsed,
      kills: run.totalKills, leaks: s.enemiesLeaked, activeTicks, fireTicks, focusTicks, moveInputTicks,
      volleys, shotsConnected: connected.size, hits, focusedHits, bossHits,
      conditionSamples, conditionHitTicks, peakHits,
      meanConditionBps: conditionSamples ? Math.round(conditionSum / conditionSamples) : null,
    };
  } finally {
    handler.fire = fire;
    handler.onShotHit = onShotHit;
    if (bossConditionBps) handler.bossConditionBps = bossConditionBps;
  }
}
