import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const runner = resolve('scripts/test-changed.mjs');

function run(args: string[], cwd = process.cwd(), expected = 0) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [runner, ...args], { cwd, encoding: 'utf8' });
  expect(status, stdout + stderr).toBe(expected);
  return stdout + stderr;
}

function plan(...files: string[]) {
  return run(['--files', files.join(','), '--plan']);
}

describe('test:changed', () => {
  it('maps every tracked implementation, tool and asset to existing tests', () => {
    const tracked = execFileSync('git', ['ls-files', '-z', 'src', 'assets', 'public', 'scripts', 'tools', 'server', 'src-tauri']);
    expect(run(['--check-coverage'])).toContain(tracked.toString().split('\0').length - 1 + ' tracked files mapped');
  });

  it('selects pack readers, table-driven pins and VFX with no direct readers', () => {
    const output = plan('assets/sprites/c1-boss/sheet.png', 'assets/sprites/core-s9-units/manifest.json', 'assets/vfx/flash.png');
    for (const test of ['artBibleClassicBosses', 'artBibleUnitPacks', 'enemyHitGeometry', 'v8PackMapping', 'v07Baselines', 'v8Fx', 'v8FxBeamSeeker', 'v8TorchFx', 'nb3Bridge']) {
      expect(output).toContain('/' + test + '.test.ts');
    }
    expect(output).not.toContain('pnpm typecheck');
  });

  it('covers stage-specific checks, UI, palettes, icons and streamed audio', () => {
    const output = plan('assets/maps/classic_s6.json', 'assets/tiles/core_s3/tileset.json', 'assets/ui/icon.png',
      'assets/palettes/core_s3.json', 'public/favicon.svg', 'public/audio/classic/bgm_classic_s1.ogg');
    for (const test of ['stageTiles', 'artBibleClassicKits', 'coreStageTiles', 'foundryVista', 'titleArtManifest', 'paletteBakery', 'appIcons', 'classicOst', 'musicMemory']) {
      expect(output).toContain('/' + test + '.test.ts');
    }
    expect(output).toContain('stage/build.mjs classic_s6 --check');
  });

  it.each([
    ['assets/ui/bosses/dossier_boss_s8_storm_kraken.png', ['render/artBibleCoreS7toS10Bosses']],
    ['src-tauri/icons/icon.ico', ['platform/appIcons']],
    ['src-tauri/tauri.conf.json', ['platform/appIcons']],
    ['index.html', ['platform/appIcons']],
    ['tools/gfx/capture.mjs', ['tools/gfxCapture', 'tools/arenaCapture']],
    ['tools/uiart/build_pixel_font.py', ['content/refitCardText']],
    ['tools/spritegen/buildCoreBossDossiers7to10.ts', ['ui/arcadeUi']],
    ['tools/tilegen/stage/configs/classic_s2.mjs', ['tools/tilegenClassic']],
    ['tools/tilegen/stage/configs/classic_s3.mjs', ['tools/tilegenClassic']],
    ['tools/tilegen/stage/configs/classic_s5.mjs', ['tools/tilegenClassic']],
    ['tools/tilegen/stage/configs/classic_s7.mjs', ['tools/tilegenClassic']],
    ['tools/tilegen/stage/configs/classic_s8.mjs', ['render/artBibleClassicKits', 'tools/tilegenClassic']],
    ['tools/tilegen/stage/assemble.mjs', ['tools/tilegenClassic']],
    ['scripts/balance-sweep.mjs', ['tools/buildProbe']],
    ['scripts/probe-options.mjs', ['tools/testChanged']],
    ['src/sim/systems/combat.ts', ['audio/effectRouting', 'sim/hitboxContract']],
    ['src/sim/systems/combatDamage.ts', ['audio/effectRouting', 'sim/hitboxContract']],
    ['src/sim/systems/combat/hits.ts', ['audio/effectRouting', 'sim/hitboxContract']],
    ['src/sim/systems/weapons/beam/hits.ts', ['audio/effectRouting']],
    ['src/render/renderer.ts', ['content/enemyHitGeometry']],
    ['src/render/pipeline/enemies.ts', ['content/enemyHitGeometry']],
    ['src/render/pipeline/renderHelpers.ts', ['render/v8PackMapping']],
    ['src/render/livingWorld/groundAftermath.ts', ['render/v8PackMapping']],
    ['src/sim/systems/weapons/beam.ts', ['audio/effectRouting']],
  ])('selects readers for %s alone', (file, readers) => {
    const output = run(['--plan', '--full', '--files', file]);
    for (const reader of readers) expect(output).toContain('tests/' + reader + '.test.ts');
  });

  it('selects genStagePacks readers even without a runtime import of either source table', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fs-stage-packs-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd });
      const reader = 'tests/tools/genStagePacks.test.ts';
      const inputs = ['src/render/pipeline/renderHelpers.ts', 'src/render/livingWorld/groundAftermath.ts'];
      for (const file of [...inputs, 'tools/spritegen/genStagePacks.mjs', reader,
        'tests/render/rendererFoundations.test.ts', 'tests/content/enemyHitGeometry.test.ts']) {
        mkdirSync(dirname(join(cwd, file)), { recursive: true });
        writeFileSync(join(cwd, file), file === reader ? "import '../../tools/spritegen/genStagePacks.mjs';" : '');
      }
      for (const file of inputs) expect(run(['--plan', '--files', file], cwd)).toContain(reader);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it.each(['w3bTileHelpers', 'pixellab_w3b_terrain_polish'])('checks Classic and Core terrain for %s', name => {
    const output = plan('tools/artgen/' + name + '.mjs');
    for (const reader of ['tools/pixellab', 'tools/pngCheck', 'tools/tilegenClassic', 'tools/tilegenCore', 'tools/tilegenStage',
      'render/stageTiles', 'render/coreStageTiles', 'render/artBibleClassicKits', 'render/classicS6Terrain', 'render/bulletContrast']) {
      expect(output).toContain('tests/' + reader + '.test.ts');
    }
  });

  it('defers all campaign suites for combat changes', () => {
    const output = plan('src/sim/systems/combat.ts');
    const deferred = output.split('\n').find(line => line.startsWith('Deferred:'));
    for (const name of ['campaignClear', 'campaignClearMastered', 'campaignContracts']) {
      expect(deferred).toContain(name + '.test.ts');
    }
    expect(output).not.toMatch(/^pnpm exec vitest run .*campaign(?:Clear|Contracts)/m);
  });

  it.each(['tests/sim/v07Balance.test.ts', 'tests/sim/determinism.test.ts'])('runs edited slow suite %s in full', file => {
    expect(plan(file).trim()).toBe('pnpm typecheck\npnpm exec vitest run ' + file);
  });

  it.each(['scripts/freeze.d.mts', 'tools/tilegen/stage/core.d.mts', 'tools/spritegen/buildCoreBossDossiers7to10.ts',
    'tests/ui/arcadeUi.test.ts', 'index.html'])('queues typecheck for %s', file => {
    expect(plan(file)).toContain('pnpm typecheck');
  });

  it('follows sim imports and defers slow suites without filtering the other tests by title', () => {
    const output = plan('src/sim/math/fixed.ts');
    expect(output).toContain('pnpm check:boundaries\npnpm typecheck');
    const commands = output.split('\n').filter(line => line.startsWith('pnpm exec vitest'));
    expect(commands).toHaveLength(2);
    for (const test of ['math', 'classicStages', 'v07Freeze', 'replay']) {
      expect(commands[0]).toContain('/' + test + '.test.ts');
    }
    expect(commands[0]).not.toMatch(/ -t |campaignClear|determinism/);
    expect(commands[1]).toBe('pnpm exec vitest run tests/sim/determinism.test.ts -t golden');
    expect(output).toMatch(/Deferred: pnpm exec vitest run .*campaignClear/);
    const full = run(['--files', 'src/sim/math/fixed.ts', '--dry-run', '--full', '--no-static']);
    expect(full).toContain('campaignClear.test.ts');
    expect(full).not.toMatch(/Deferred:|check:boundaries|typecheck/);
  });

  it('includes content contract checks for registry changes', () => {
    const output = plan('src/content/registry.ts');
    for (const test of ['contentHashCoverage', 'v07Catalog']) expect(output).toContain('/' + test + '.test.ts');
  });

  it('targets the relay, desktop packaging, generator imports and scripts', () => {
    const output = plan('server/roomCore.mjs', 'src-tauri/Cargo.toml', 'tools/spritegen/units/bossC1/fx.ts',
      'tools/tilegen/stage/build.mjs', 'tools/gfx/metrics.mjs', 'scripts/check-boundaries.mjs');
    expect(output).toContain('pnpm exec tsc -p tsconfig.server.json --noEmit');
    expect(output).toContain('pnpm test:rust');
    expect(output).toContain('pnpm check:boundaries');
    for (const test of ['onlineRoom', 'onlineRelay', 'cloudflareRelay', 'tauriHost', 'v07Freeze', 'artBibleClassicBosses', 'tilegenCore', 'gfxMetrics', 'checkBoundaries']) {
      expect(output).toContain('/' + test + '.test.ts');
    }
  });

  it('allows docs-only changes while protecting document pins and build configuration', () => {
    expect(plan('README.md', 'docs/archive/plans/example.md')).toContain('No checks selected');
    expect(plan('docs/verification.md').trim()).toBe('pnpm exec vitest run tests/sim/v07Freeze.test.ts');
    expect(plan('.github/workflows/pages.yml')).toContain('tests/tools/webBundle.test.ts');
  }, 60_000);

  it('rejects unmapped changes even alongside mapped files, invalid usage and git errors', () => {
    expect(run(['--files', 'README.md,assets/unknown/x.bin', '--plan'], undefined, 2)).toContain('Unmapped path: assets/unknown/x.bin');
    run(['--files', '../src/sim/math/fixed.ts'], undefined, 2);
    run(['--base', 'invalid..ref', '--plan'], undefined, 2);
  }, 60_000);

  it.each([['--files', 'README.md'], ['--base', 'HEAD']])('rejects repeated %s', (flag, value) => {
    expect(run(['--plan', flag, value, flag + '=' + value], undefined, 2)).toContain('Use ' + flag + ' once.');
  });

  it('follows URL dependencies and rejects a golden filter executing zero tests', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fs-empty-filter-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd });
      symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'junction');
      writeFileSync(join(cwd, 'package.json'), '{"private":true}');
      mkdirSync(join(cwd, 'tests/sim'), { recursive: true });
      const file = 'tests/sim/determinism.test.ts';
      writeFileSync(join(cwd, 'tests/sim/input.ts'), '');
      writeFileSync(join(cwd, file), "import { it } from 'vitest'; new URL('./input.ts', import.meta.url); it('other case', () => {});");
      const output = run(['--no-static', '--files', 'tests/sim/input.ts'], cwd, 1);
      expect(output).toContain('pnpm exec vitest run ' + file + ' -t golden');
      expect(output).toContain('No tests executed');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('unions merge-base, staged rename, deleted imports and untracked files with NUL-safe names', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'fs-changed-'));
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd });
    function write(file: string, text = '') {
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), text);
    }
    try {
      git('init', '-q');
      for (const name of ['platform/appIcons', 'platform/tauriHost', 'sim/v07Freeze', 'ui/arcadeUi', 'ui/v07UiPolish']) {
        write('tests/' + name + '.test.ts');
      }
      write('public/old\ticon.svg', 'icon');
      write('src/ui/deleted.ts');
      write('tests/helpers/view.ts', "import '@ui/deleted.js'");
      write('tests/ui/importer.test.ts', "import '../helpers/view'");
      git('add', '.');
      git('commit', '-qm', 'base');
      write('CORE_DESIGN.md');
      git('add', '.');
      git('commit', '-qm', 'pin');
      mkdirSync(join(cwd, 'src-tauri'));
      git('mv', 'public/old\ticon.svg', 'src-tauri/new icon.svg');
      rmSync(join(cwd, 'src/ui/deleted.ts'));
      write('tests/ui/untracked.test.ts');
      const output = run(['--base', 'HEAD~1', '--plan'], cwd);
      for (const test of ['appIcons', 'tauriHost', 'v07Freeze', 'importer', 'untracked']) {
        expect(output).toContain('/' + test + '.test.ts');
      }
      expect(run(['--plan'], cwd)).not.toContain('v07Freeze');
      rmSync(join(cwd, 'tests/platform/tauriHost.test.ts'));
      expect(run(['--check-coverage'], cwd, 2)).toContain('Missing test');
      write('tools/unowned/file.mjs');
      write('tests/platform/tauriHost.test.ts');
      git('add', 'tools');
      expect(run(['--check-coverage'], cwd, 2)).toContain('Unmapped path: tools/unowned/file.mjs');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
