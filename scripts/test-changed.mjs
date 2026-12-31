// Run from the repository root. Keep explicit ownership for runtime FS reads and generated assets.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { posix, relative, sep } from 'node:path';
import ts from 'typescript';
import { pathAliases } from './path-aliases.mjs';
import { parseOptions } from './probe-options.mjs';

const aliases = new Map(Object.entries(pathAliases).map(([key, dir]) =>
  [key, relative(import.meta.dirname + '/..', dir).split(sep).join('/')]));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 << 20 });
const list = (...args) => git('ls-files', '-z', ...args).split('\0').filter(Boolean);
const roots = /^(src|assets|public|scripts|tools|server|src-tauri|\.github|\.githooks|\.agents|\.claude)\//;
const suite = /^tests\/([\s\S]+)\.test\.tsx?$/;
const slow = /^tests\/(sim\/(classicCampaignLive|campaignClear(?:Mastered)?|campaignContracts|v07Balance|pacingDeadAir|pacingInvariants|overhauls\/flamer|determinism)|content\/(classicStages.*Live|classicStages[16]to|budgets))/;
const golden = 'tests/sim/determinism.test.ts';
const smoke = 'PLAYWRIGHT_PORT=<port> pnpm test:smoke';
const audit = 'CLASSIC_MIX_AUDIT=1 pnpm exec vitest run tests/audio/classicMix.test.ts';

function changes(options, untracked) {
  if (options.files !== undefined) {
    const paths = options.files.split(',').map(p => posix.normalize(p.trim()));
    if (paths.some(p => /^(?:\.{1,2}(?:\/|$)|\/)/.test(p))) throw Error('Expected repo-relative --files paths');
    return new Set(paths);
  }
  const paths = new Set(untracked);
  function diff(...args) {
    const fields = git('diff', '--name-status', '-z', '-M', ...args, '--').split('\0');
    for (let i = 0; i < fields.length - 1;) {
      const status = fields[i++];
      paths.add(fields[i++]);
      if (/^[RC]/.test(status)) paths.add(fields[i++]);
    }
  }
  if (options.base !== undefined) diff(git('merge-base', '--', options.base, 'HEAD').trim(), 'HEAD');
  diff('HEAD');
  diff('--cached');
  return paths;
}

function reverseImports(files) {
  const graph = new Map();
  function edge(from, to) {
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from).add(to);
  }
  for (const file of files) {
    // genStagePacks reads these tables as source text, so its importers need an explicit edge.
    if (/^src\/render\/(?:pipeline\/renderHelpers|livingWorld\/groundAftermath)\.ts$/.test(file)) {
      edge(file, 'tools/spritegen/genStagePacks.mjs');
    }
    if (!/^(src|tests|scripts|tools)\/.*\.(?:[cm]?[jt]s|tsx)$/.test(file) || !existsSync(file)) continue;
    const code = readFileSync(file, 'utf8');
    for (const [, spec] of code.matchAll(/\bnew\s+URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)) {
      edge(posix.join(posix.dirname(file), spec), file);
    }
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
      const spec = fileName.split(/[?#]/)[0];
      const [prefix] = spec.split('/');
      const base = aliases.get(prefix);
      if (!base && !spec.startsWith('.')) continue;
      const target = base ? base + spec.slice(prefix.length) : posix.join(posix.dirname(file), spec);
      const stem = target.replace(/\.js$/, '');
      for (const suffix of ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '.css', '/index.ts', '/index.tsx']) {
        const dep = stem + suffix;
        if (files.has(dep)) edge(dep, file);
      }
    }
    // CLI fixtures contain paths as example input, not as assets the test consumes.
    if (!file.startsWith('tests/') || file === 'tests/tools/testChanged.test.ts') continue;
    // A manifest or sheet identifies the whole pack. Some table-driven readers join dir at runtime.
    for (const [literal] of code.matchAll(/\b(?:assets|public)\/[\w./-]+/g)) {
      if (/^assets\/(maps|tiles)\/?$/.test(literal)) continue; // Stage-specific rules below.
      const pack = /^assets\/sprites\/[\w.-]+/.exec(literal);
      edge(pack?.[0] ?? literal.replace(/\/$/, ''), file);
    }
    for (const [, dir] of code.matchAll(/\bdir:\s*['"]([\w-]+)['"]/g)) edge('assets/sprites/' + dir, file);
  }
  return file => {
    const visited = new Set([file]);
    if (/^(assets|public)\//.test(file)) {
      for (let d = posix.dirname(file); d.includes('/'); d = posix.dirname(d)) visited.add(d);
    }
    // Set iteration visits newly added importers too, and terminates on cycles.
    for (const dep of visited) for (const importer of graph.get(dep) ?? []) visited.add(importer);
    return [...visited].filter(p => suite.test(p) && existsSync(p));
  };
}

const freeze = 'sim/v07Freeze';
const rules = [
  [/^src\/sim\//, 'sim/v07Freeze sim/replay sim/determinism', 'pnpm freeze:sim if pins shift'],
  [/^src\/sim\/systems\/(?:combat(?:\/.+|[^/]*)|weapons\/.+)\.ts$/, 'audio/effectRouting'],
  [/^src\/sim\/systems\/combat(?:\/.+|[^/]*)\.ts$/, 'sim/hitboxContract'],
  [/^src\/content\//, 'sim/v07Freeze content/contentHashCoverage content/v07Catalog sim/determinism', 'pnpm balance:sweep for balance changes'],
  [/^src\/render\/(?:renderer\.ts$|pipeline\/)/, 'content/enemyHitGeometry'],
  [/^src\/render\//, 'render/rendererFoundations', smoke + ' and pnpm gfx:capture'],
  [/^src\/(app\/|App\.tsx$)/, 'app/gameController', smoke],
  [/^src\/(ui\/|main\.tsx$|index\.css$)/, 'ui/arcadeUi ui/v07UiPolish', smoke + ' and owning E2E spec'],
  [/^src\/audio\//, 'audio/*', audit],
  [/^src\/platform\//, 'platform/*', 'Chromium onlineCoop.spec.ts and rendererRecovery.spec.ts'],
  [/^assets\/sprites\//, 'render/v8PackMapping render/v07Baselines'],
  [/^assets\/sprites\/(?!.*(?:-landmarks|v7-planes))/, 'content/enemyHitGeometry', 'node tools/simsize/enemyHitGeometry.mjs --check'],
  [/^assets\/(tiles|maps)\/classic_s/, 'render/stageTiles render/classicArenas render/seaLight'],
  [/^assets\/(tiles|maps)\/classic_s(?:[135689]|10)\b/, 'render/artBibleClassicKits'],
  [/^assets\/(tiles|maps)\/classic_s[25]\b/, 'render/arenaHarbor'],
  [/^assets\/(tiles|maps)\/classic_s[46]\b/, 'render/arenaRail'],
  [/^assets\/(tiles|maps)\/classic_s[79]\b/, 'render/arenaNorth'],
  [/^assets\/tiles\//, 'render/bulletContrast'],
  [/^assets\/(tiles|maps)\/core_s/, 'render/coreStageTiles'],
  [/^assets\/(tiles|maps)\/core_s2\b/, 'render/seaLight'],
  [/^assets\/(tiles|maps)\/core_s3\b/, 'render/foundryVista'],
  [/^assets\/tiles\/(pilot-p|sources)\//, 'render/stageTiles render/coreStageTiles tools/tilegen*'],
  [/^assets\/palettes\//, 'render/paletteBakery render/bulletContrast render/artBible*'],
  [/^assets\/ui\//, 'ui/titleArtManifest ui/refitBayIcons ui/v8PolishP6 ui/r2Presentation platform/appIcons', 'node tools/uiart/build_r2_presentation.mjs --check'],
  [/^assets\/ui\/bosses\/dossier_[^/]+\.png$/, 'render/artBibleCoreS7toS10Bosses'],
  [/^assets\/vfx\//, 'render/v8Fx render/v8FxBeamSeeker render/v8TorchFx render/v07Baselines tools/nb3Bridge'],
  [/^public\/audio\/classic\//, 'audio/classicOst audio/musicMemory', audit],
  [/^(?:public\/[^/]+|src-tauri\/icons\/icon\.ico|src-tauri\/tauri\.conf\.json|index\.html)$/, 'platform/appIcons'],
  [/^tools\/tilegen\//, 'tools/tilegen*', 'node tools/tilegen/stage/build.mjs <stage> --check'],
  // Require the regeneration suite even if other tilegen* suites still match.
  [/^tools\/tilegen\/stage\//, 'tools/tilegenClassic'],
  [/^tools\/tilegen\/stage\/configs\/classic_s8\.mjs$/, 'render/artBibleClassicKits'],
  [/^tools\/(spritegen|pixelmask)\//, 'render/artBible* tools/nb3Bridge', 'Run the owning sprite build with --check'],
  [/^tools\/spritegen\/buildCoreBossDossiers7to10\.ts$/, 'ui/arcadeUi'],
  [/^tools\/gfx\/capture\.mjs$/, 'tools/gfxCapture tools/arenaCapture'],
  [/^tools\/artgen\/(?:w3bTileHelpers|pixellab_w3b_[^/]+)\.mjs$/,
    'tools/pixellab tools/pngCheck tools/tilegen* render/stageTiles render/coreStageTiles render/artBibleClassicKits render/classicS6Terrain render/bulletContrast',
    'node tools/artgen/pixellab_w3b_terrain_polish.mjs --check'],
  [/^tools\/(artgen|uiart|gfx|simsize|reference)\//, 'tools/nb3Bridge tools/gfxMetrics', 'Run the owning generator with --check where supported'],
  [/^tools\/simsize\//, 'content/enemyHitGeometry'],
  [/^tools\/uiart\//, 'ui/titleArtManifest ui/r2Presentation ui/v8PolishP6 render/uiAssetsPin'],
  [/^tools\/uiart\/build_pixel_font\.py$/, 'content/refitCardText'],
  [/^scripts\/check-boundaries\./, 'tools/checkBoundaries'],
  [/^scripts\/tsc7\./, 'tools/checkBoundaries', 'pnpm build'],
  [/^scripts\/check-web-bundle\./, 'tools/webBundle'],
  [/^scripts\/freeze\./, 'tools/freeze'],
  [/^scripts\/(sim-probe|balance-sweep|probe-options|path-aliases)\./, 'tools/simProbe'],
  [/^scripts\/(build-probe|balance-sweep|probe-options|path-aliases)\./, 'tools/buildProbe'],
  [/^scripts\/path-aliases\./, 'tools/checkBoundaries tools/testChanged'],
  [/^(?:scripts\/(?:test-changed|probe-options)\.|\.githooks\/)/, 'tools/testChanged'],
  [/^(?:package\.json|\.github\/workflows\/release-parity\.yml)$/, 'tools/testChanged'],
  [/^server\//, 'platform/onlineRelay platform/cloudflareRelay platform/onlineRoom', 'PLAYWRIGHT_PORT=<port> pnpm exec playwright test tests/e2e/onlineCoop.spec.ts --project=chromium'],
  [/^src-tauri\//, 'platform/tauriHost', 'pnpm test:rust'],
  [/^src-tauri\/(Cargo\.(toml|lock)|tauri\.conf\.json)$/, freeze],
  [/^(ARCHITECTURE\.md|CORE_DESIGN\.md|docs\/verification\.md|tests\/QUARANTINE\.md)$/, freeze],
  [/^tests\/e2e\//, freeze, 'Run the owning Playwright spec with --project=chromium'],
];
const config = /^(package\.json|pnpm-lock\.yaml|tsconfig.*\.json|(?:vite|vitest|playwright)\.config\.ts|index\.html|\.github\/workflows\/.*)$/;

function planner(files) {
  const reachable = reverseImports(files);
  const tests = new Map();
  for (const file of files) {
    const name = suite.exec(file)?.[1];
    if (name && existsSync(file)) tests.set(name, file);
  }
  return file => {
    const selected = new Set(reachable(file));
    const notes = new Set();
    function add(names, note) {
      if (note) notes.add(note);
      for (const name of names.split(' ')) {
        const matches = name.endsWith('*')
          ? [...tests.keys()].filter(key => key.startsWith(name.slice(0, -1)))
          : tests.has(name) ? [name] : [];
        if (!matches.length) throw Error('Missing test for ' + file + ': tests/' + name);
        for (const key of matches) selected.add(tests.get(key));
      }
    }
    for (const [pattern, names, note] of rules) if (pattern.test(file)) add(names, note);
    if (config.test(file)) add('sim/v07Freeze tools/webBundle platform/tauriHost tools/checkBoundaries', 'pnpm build and PLAYWRIGHT_PORT=<port> pnpm verify:v1');
    if (/^tests\//.test(file) && !selected.size) add(freeze);
    const pack = /^assets\/sprites\/([^/]+)\//.exec(file)?.[1];
    if (pack && !pack.endsWith('-landmarks')) notes.add('pnpm freeze:art -- --pack ' + pack);
    const stage = /^assets\/(?:tiles|maps)\/((?:classic|core)_s\d+)\b/.exec(file);
    if (stage) notes.add('node tools/tilegen/stage/build.mjs ' + stage[1] + ' --check');
    if (!selected.size && !/^(docs\/|\.agents\/skills\/|\.claude\/skills$|[^/]+\.md$|\.gitignore$|\.ignore$)/.test(file)) throw Error('Unmapped path: ' + file);
    return { selected, notes };
  };
}

function run(args, plan) {
  console.log('pnpm ' + args.join(' '));
  if (plan) return;
  const dir = args[1] === 'vitest' && mkdtempSync('node_modules/.changed-');
  try {
    // Vitest returns success for a title filter that skips every test.
    if (dir) args.push('--reporter=dot', '--reporter=json', '--outputFile.json=' + dir + '/results.json');
    const result = spawnSync('pnpm', args, { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
    if (dir && !(JSON.parse(readFileSync(dir + '/results.json', 'utf8')).numPassedTests > 0)) {
      console.error('No tests executed');
      return 1;
    }
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const opts = parseOptions(process.argv.slice(2), {
    base: { type: 'string' }, files: { type: 'string' }, plan: { type: 'boolean' },
    'dry-run': { type: 'boolean' }, full: { type: 'boolean' },
    'no-static': { type: 'boolean' }, 'check-coverage': { type: 'boolean' },
  });
  if (opts.files !== undefined && opts.base !== undefined) throw Error('Choose --files or --base');
  const tracked = list();
  const coverage = opts['check-coverage'];
  if (coverage && (opts.files !== undefined || opts.base !== undefined)) throw Error('Coverage always checks all tracked files');
  const untracked = coverage ? [] : list('--others', '--exclude-standard');
  const paths = coverage ? tracked.filter(p => roots.test(p)) : [...changes(opts, untracked)];
  const select = planner(new Set([...tracked, ...untracked, ...paths]));
  const selected = new Set();
  const notes = new Set();
  for (const path of paths) {
    const mapped = select(path);
    for (const test of mapped.selected) selected.add(test);
    for (const note of mapped.notes) notes.add(note);
  }
  if (coverage) {
    if (!paths.length) throw Error('No tracked files to check');
    console.log('Coverage: ' + paths.length + ' tracked files mapped to existing tests');
    return 0;
  }
  const commands = [];
  const isSource = paths.some(p => config.test(p) || p.startsWith('src/') || p === 'scripts/tsc7.mjs');
  if (!opts['no-static']) {
    if (isSource || paths.includes('scripts/check-boundaries.mjs')) commands.push(['check:boundaries']);
    if (isSource || paths.some(p => /^(?:tests|scripts|tools)\/.*\.(?:tsx?|d\.mts)$/.test(p))) commands.push(['typecheck']);
    // Match the explicit TypeScript 5.9 server check in ci-checks.yml.
    if (paths.some(p => p.startsWith('server/') || p === 'tsconfig.server.json')) commands.push(['exec', 'node', 'node_modules/typescript/bin/tsc', '-p', 'tsconfig.server.json', '--noEmit']);
  }
  const changed = new Set(paths);
  const deferred = [...selected].filter(p => !opts.full && !changed.has(p) && slow.test(p)).sort();
  for (const test of deferred) selected.delete(test);
  const vitest = ['exec', 'vitest', 'run'];
  if (selected.size) commands.push([...vitest, ...[...selected].sort()]);
  if (deferred.includes(golden)) commands.push([...vitest, golden, '-t', 'golden']);
  if (deferred.length) console.log('Deferred: pnpm exec vitest run ' + deferred.join(' '));
  for (const note of [...notes].sort()) console.log('Also check: ' + note);
  if (!commands.length) console.log('No checks selected');
  for (const command of commands) {
    const status = run(command, opts.plan || opts['dry-run']);
    if (status) return status;
  }
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
