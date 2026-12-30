import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { isLegalUpgradeMask, upgradeCount } from '@content/weaponUpgrades';
import { FX_SCALE, INPUT_BIT, TICK_HZ } from '@sim/constants';
import { WEAPON_BEHAVIORS } from '@sim/systems/weapons/index';
import { runHumanTelemetry } from '../sim/bots/balanceHarness';
import { buildSchedule, catalog, defaults, runBuildProbe } from '../sim/bots/buildProbe';

function probe(...args: string[]) {
  const result = spawnSync(process.execPath, ['scripts/build-probe.mjs', '--', ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

describe('flight review build probe', () => {
  it('schedules all 72 legal builds over the same 24 Otakebi cases without running the matrix', () => {
    const cases = [...buildSchedule()];
    expect(cases).toHaveLength(1_728);
    expect(new Set(cases.map(c => JSON.stringify(c))).size).toBe(1_728);
    expect(new Set(cases.map(c => [c.weapon, c.mask].join('/'))).size).toBe(72);
    expect(cases.every(c => c.stage === 'sec_6_sky_citadel' && c.segment === 7 && c.start === 'boss' && c.preset === 'average')).toBe(true);
    expect(defaults.masks.every(m => isLegalUpgradeMask(m) && upgradeCount(m) === 5)).toBe(true);
    expect(defaults.seeds).toEqual([101, 202, 303, 404, 505, 606]);
    expect(defaults.y).toEqual([272, 190]);
    expect(defaults.fire).toEqual(['ordinary', 'continuous']);
  });

  it('validates ranges, duplicate values and policies before scheduling', async () => {
    const { schedule } = await import(new URL('../../scripts/build-probe.mjs', import.meta.url).href);
    expect(schedule({}, catalog, defaults)).toEqual(defaults);
    for (const [key, value] of Object.entries({
      seeds: '7,07', y: String(catalog.maxY + 1), ticks: '0', start: 'middle', fire: 'hold', masks: '31,31',
    })) {
      expect(() => schedule({ [key]: value }, catalog, defaults)).toThrow(`--${key}`);
    }
  });

  it('keeps the default controller trace and applies continuous FIRE after every decision', () => {
    const options = {
      seed: 101, preset: 'average', p1WeaponId: 'wpn_spread', startSectorId: 'classic_s1', maxTicks: 100,
    } as const;
    // During runway rollout the world masks controls, so the controller sees identical states in both arms.
    const ordinary: number[] = [];
    const held: number[] = [];
    const historical = runHumanTelemetry(options, (_, mask) => ordinary.push(mask));
    expect(runHumanTelemetry({ ...options, firePolicy: 'ordinary' })).toEqual(historical);
    runHumanTelemetry({ ...options, firePolicy: 'continuous' }, (_, mask) => held.push(mask));
    expect(ordinary.some(mask => !(mask & INPUT_BIT.FIRE))).toBe(true);
    expect(held).toEqual(ordinary.map(mask => mask | INPUT_BIT.FIRE));
  });

  it('observes real impacts and engaged winning time without changing the fight or retaining hooks', () => {
    const [c] = [...buildSchedule({ ...defaults, planes: ['wpn_seeker'], fire: ['continuous'], masks: [31], y: [272], seeds: [101] })];
    const handler = WEAPON_BEHAVIORS.wpn_seeker;
    const before = { ...handler };
    const row = runBuildProbe(c!);
    expect(handler).toEqual(before);
    const plain = runHumanTelemetry({
      preset: 'average', seed: 101, p1WeaponId: 'wpn_seeker', startSectorId: defaults.stage, startSegmentIndex: 7,
      firePolicy: 'continuous', paramsOverride: { holdYFx: 272 * FX_SCALE },
      practiceSnapshot: [{ weaponId: 'wpn_seeker', weaponLevel: 6, upgradeMask: 31, modules: [] }, null],
    });
    const s = plain.stages[0]!;
    expect(row).toMatchObject({
      outcome: 'clear', ticks: plain.totalTicks, bossDefeated: true, bossTimedOut: false,
      winSeconds: s.bossFightTicks / TICK_HZ, deaths: plain.totalDeaths, kills: plain.totalKills,
      level: 6, modules: 0, overhauls: 5, bossLevel: 6, bossModules: 0, ranks: [3, 2, 0],
    });
    expect(row.volleys).toBeGreaterThan(0);
    expect(row.shotsConnected).toBeGreaterThan(0);
    expect(row.shotsConnected).toBeLessThanOrEqual(row.hits);
    expect(row.conditionSamples).toBe(row.bossHits);
    expect(row.conditionHitTicks).toBeGreaterThan(0);
    expect(row.meanConditionBps).toBeGreaterThan(0);
    expect(row.meanConditionBps).toBeLessThanOrEqual(10_000);
  });

  it('emits one compact JSON line per position and policy, with caps separate from boss timeouts', { timeout: 60_000 }, () => {
    const result = probe('--planes', 'wpn_spread', '--masks', '31', '--seeds', '101', '--ticks', '450');
    expect(result.status, result.stderr).toBe(0);
    const rows = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    expect(rows.map(row => [row.y, row.firePolicy])).toEqual([
      [272, 'ordinary'], [190, 'ordinary'], [272, 'continuous'], [190, 'continuous'],
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({
        boss: 'boss_s6_otakebi', outcome: 'cap', bossTimedOut: false, ticks: 450, winSeconds: null,
        level: 6, modules: 0, overhauls: 5, preset: 'average', threat: 0, seed: 101,
      });
      expect(row.activeTicks).toBeGreaterThan(0);
      expect(row.activeTicks).toBeLessThan(row.ticks);
      if (row.firePolicy === 'continuous') expect(row.fireTicks).toBe(row.activeTicks);
      else expect(row.fireTicks).toBeLessThan(row.activeTicks);
    }
    // Choke is always-on at full range, so continuous BUCKSHOT holds Focus at both y=272 and y=190.
    expect(rows[2].focusTicks).toBeGreaterThan(0);
    expect(rows[2].focusedHits).toBeGreaterThan(0);
    expect(rows[3].focusTicks).toBeGreaterThan(0);
    expect(rows[3].focusedHits).toBeGreaterThan(0);
    expect(result.stderr).toContain('caps 1');
  });

  it('allows a bossless stage only from its stage start', { timeout: 60_000 }, () => {
    const args = ['--stage', 'classic_s1', '--planes', 'wpn_beam', '--masks', '31', '--seeds', '7', '--ticks', '10'];
    const invalid = probe(...args);
    expect(invalid.status).toBe(2);
    expect(invalid.stderr).toContain('--start stage');
    expect(invalid.stdout).toBe('');
    const valid = probe(...args, '--start', 'stage', '--preset', 'skilled', '--y', '220', '--fire', 'continuous');
    expect(valid.status, valid.stderr).toBe(0);
    expect(JSON.parse(valid.stdout)).toMatchObject({
      stage: 'classic_s1', segment: 0, boss: null, bossSpawned: false, seed: 7, y: 220, preset: 'skilled',
      activeTicks: 0, conditionSamples: 0, meanConditionBps: null,
    });
  });
});

it.each([
  ['--typo', '1'], ['--planes', 'wpn_missing'], ['--campaign', 'cor'],
  ['--preset', 'expert'], ['--seeds', '0'], ['--seeds', '1.2'], ['--jobs', '0'],
  ['--threat', '1,'], ['--fire', 'hold'], ['--planes', 'toString'],
])('rejects invalid sweep input %s %s before launching workers', (flag, value) => {
  const run = spawnSync(process.execPath, ['scripts/balance-sweep.mjs', '--', flag, value], { encoding: 'utf8' });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain(flag);
  expect(run.stdout).toBe('');
});

it.each([
  ['--planes', 'wpn_missing'], ['--preset', 'expert'], ['--seeds', '7,-1'], ['--list', '--start=stage'],
])(
  'rejects invalid build probe input %s %s', (flag, value) => {
    const run = probe(flag, value);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(flag);
    expect(run.stdout).toBe('');
  },
);
