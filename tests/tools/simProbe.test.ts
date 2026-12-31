import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function probe(...args: string[]) {
  const result = spawnSync(process.execPath, ['scripts/sim-probe.mjs', '--', ...args], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

describe('sim probe CLI', () => {
  it('writes byte-identical JSONL for each stage and seed', { timeout: 60_000 }, () => {
    const args = ['--stage', 'classic_s1,classic_s2', '--seeds', '7,8', '--ticks', '300'];
    const first = probe(...args);
    const second = probe(...args);
    expect(first.status, first.stderr).toBe(0);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    const rows = first.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
    expect(rows.map(row => [row.stage, row.seed])).toEqual([
      ['classic_s1', 7], ['classic_s1', 8], ['classic_s2', 7], ['classic_s2', 8],
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({
        probeFormat: 1, simSchemaVersion: expect.any(Number), contentHash: expect.any(Number), campaign: 'classic', bot: 'baseline',
        weapon: 'wpn_spread', outcome: 'cap', ticks: 300, maxTicks: 300, score: expect.any(Number),
        stateHash: expect.any(Number), telemetry: { sectorId: row.stage },
      });
    }
  });

  it('returns human combat telemetry at the arrival par for a later stage', () => {
    const run = probe('--stage', 'classic_s8', '--bot', 'average', '--ticks', '300');
    expect(run.status, run.stderr).toBe(0);
    const row = JSON.parse(run.stdout);
    expect(row).toMatchObject({
      seed: 7, outcome: 'cap', ticks: 300, totalDeaths: expect.any(Number),
      telemetry: {
        enemiesKilled: expect.any(Number), enemiesLeaked: expect.any(Number), enemyStats: expect.any(Object),
        bossFightTicks: expect.any(Number), bossEncounterTicks: expect.any(Number),
      },
    });
    expect(row.telemetry.arrivalWeaponLevel).toBeGreaterThan(1);
  });

  it('rejects a bad stage before emitting any results and lists valid ids', () => {
    const run = probe('--stage', 'classic_s1,no-such-stage');
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
    expect(run.stderr).toContain('no-such-stage');
    expect(run.stderr).toContain('classic_s10');
  });
});

// Block Vite instead of imposing a machine-dependent wall-clock limit.
it.each(['sim', 'build'])('%s probe lists its catalog and rejects invalid input without Vite', { timeout: 60_000 }, name => {
  const guard = `import { registerHooks } from 'node:module';
    registerHooks({ resolve(id, context, next) {
      if (id === 'vite') throw new Error('Unexpected Vite import');
      return next(id, context);
    } });`;
  const run = (...args: string[]) => spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(guard), `scripts/${name}-probe.mjs`, ...args,
  ], { encoding: 'utf8' });
  const list = run('--list');
  expect(list.status, list.stderr).toBe(0);
  const catalog = JSON.parse(list.stdout);
  expect(catalog.stages).toContainEqual(name === 'sim' ? 'classic_s1' : expect.objectContaining({ stage: 'classic_s1' }));
  expect(catalog.weapons ?? catalog.planes).toContain('wpn_spread');
  expect(catalog.bots ?? catalog.presets).toContain('average');

  const invalid = run('--stage', 'no-such-stage');
  expect(invalid.status, invalid.stderr).toBe(2);
  expect(invalid.stdout).toBe('');
  expect(invalid.stderr).toContain('no-such-stage');
});

it.each([['--typo', '1'], ['--weapon', 'wpn_missing'], ['--bot', 'expert'], ['--seeds', '7,4294967296']])(
  'rejects invalid sim probe input %s %s', (flag, value) => {
    const run = probe('--stage', 'classic_s1', flag, value);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain(flag);
    expect(run.stdout).toBe('');
  },
);

it.each([
  ['--stage', 'classic_s1,classic_s2,classic_s1', '"classic_s1"'], ['--seeds', '7,8,07', '7'],
  ['--weapon', 'wpn_beam,wpn_beam', '"wpn_beam"'], ['--bot', 'average,average', '"average"'],
])('rejects a repeated sim probe value in %s %s', (flag, value, repeated) => {
  const run = probe(...(flag === '--stage' ? [] : ['--stage', 'classic_s1']), flag, value);
  expect(run.status, run.stderr).toBe(2);
  expect(run.stderr).toContain(`Duplicate ${flag} value ${repeated}.`);
  expect(run.stdout).toBe('');
});

it('classifies a timed-out boss before the Victory phase', () => {
  const vite = `export function createServer() {
    return {
      close() {},
      ssrLoadModule() {
        return {
          buildParSnapshot() {},
          runHumanTelemetry: () => ({ outcome: 'Victory', stages: [{ bossTimedOut: true }] }),
        };
      },
    };
  }`;
  const hook = `import { registerHooks } from 'node:module';
    registerHooks({ resolve(id, context, next) {
      if (id === 'vite') return { shortCircuit: true, url: ${JSON.stringify('data:text/javascript,' + encodeURIComponent(vite))} };
      return next(id, context);
    } });`;
  const run = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(hook), 'scripts/sim-probe.mjs', '--stage', 'classic_s1', '--bot', 'average',
  ], { encoding: 'utf8' });
  expect(run.status, run.stderr).toBe(0);
  expect(JSON.parse(run.stdout).outcome).toBe('boss_timeout');
});
