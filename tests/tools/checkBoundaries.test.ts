import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const check = (cwd: string) => spawnSync(process.execPath, ['scripts/check-boundaries.mjs'], { cwd, encoding: 'utf8' });

it('keeps the standalone checker, TypeScript and probe aliases in sync', async () => {
  const { pathAliases, createPathAliases } = await import(new URL('../../scripts/path-aliases.mjs', import.meta.url).href);
  const layers = ['sim', 'content', 'render', 'audio', 'platform', 'app', 'ui'];
  const aliases = Object.fromEntries(layers.map(layer => [`@${layer}`, resolve('src', layer)]));
  expect(pathAliases).toEqual(aliases);
  expect(createPathAliases('fixture')).toEqual(
    Object.fromEntries(layers.map(layer => [`@${layer}`, resolve('fixture', 'src', layer)])),
  );

  const { paths } = JSON.parse(readFileSync('tsconfig.json', 'utf8')).compilerOptions;
  const tsPaths = Object.entries<string[]>(paths).map(([key, targets]) => [key, targets.map(target => resolve(target))]);
  expect(Object.fromEntries(tsPaths)).toEqual(
    Object.fromEntries(layers.map(layer => [`@${layer}/*`, [resolve('src', layer, '*')]])),
  );

  // Fixtures copy only the checker. Inspect its inline map without executing the CLI.
  const checker = readFileSync('scripts/check-boundaries.mjs', 'utf8');
  const body = /const ALIAS_MAP\s*=\s*\{([^}]+)\}/.exec(checker)?.[1];
  const entries = body?.trim().split('\n').map(line => line.trim().replace(/,$/, '')).sort();
  expect(entries).toEqual(layers.map(layer => `'@${layer}/': path.join(srcDir, '${layer}') + path.sep`).sort());
});

it('accepts the live source tree', () => {
  const result = check(process.cwd());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('0 violations');
});

it('rejects dynamic code, unauditable imports and computed worklet globals', () => {
  const root = mkdtempSync(join(tmpdir(), 'fs-boundaries-'));
  try {
    mkdirSync(join(root, 'scripts'));
    copyFileSync('scripts/check-boundaries.mjs', join(root, 'scripts/check-boundaries.mjs'));
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
    const fixtures = {
      'sim/test': [
        "Function('')", "new Function('')", "eval('')", "(0, eval)('')", 'const indirect = eval',
        'import(`@ui/main`)', 'import(`./local`)', 'import(`./${name}`)', 'import(path)',
      ],
      'ui/test': ['import(`@audio/sfx`)', "import('@render/' + name)"],
      'audio/fmWorklet': ["globalThis['fetch']", 'globalThis[key]', "window['anything']", 'scope[key]', 'globalThis.self[key]'],
      'audio/fmCore': ['self[key]'],
    };
    for (const [file, lines] of Object.entries(fixtures)) {
      mkdirSync(join(root, 'src', file.split('/')[0]!), { recursive: true });
      writeFileSync(join(root, 'src', file + '.ts'), lines.join(';\n'));
    }
    const result = check(root);
    expect(result.status).toBe(1);
    for (const [file, lines] of Object.entries(fixtures)) {
      lines.forEach((_, i) => expect(result.stderr).toContain(`src/${file}.ts:${i + 1}:`));
    }
    // Type-only / enum-member / destructuring property-key usages of Function/eval must not false-positive.
    writeFileSync(
      join(root, 'src/sim/test.ts'),
      'export type Fn = Function;\nexport enum E { Function }\nexport const pick = (o: { eval: number }) => { const { eval: e } = o; return e; };\n',
    );
    rmSync(join(root, 'src/ui'), { recursive: true, force: true });
    rmSync(join(root, 'src/audio'), { recursive: true, force: true });
    const clean = check(root);
    expect(clean.status, clean.stderr).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('rejects .constructor, parseFloat, render/platform/ui layer leaks, and src/ / /src/ bare root imports', () => {
  const root = mkdtempSync(join(tmpdir(), 'fs-boundaries-p6-'));
  try {
    mkdirSync(join(root, 'scripts'));
    copyFileSync('scripts/check-boundaries.mjs', join(root, 'scripts/check-boundaries.mjs'));
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
    for (const dir of ['sim', 'content', 'render', 'platform', 'ui', 'audio', 'app']) {
      mkdirSync(join(root, 'src', dir), { recursive: true });
    }
    // Target modules for resolution & cycle checks
    writeFileSync(join(root, 'src/sim/constants.ts'), 'export const X = 1;\n');
    writeFileSync(join(root, 'src/sim/step.ts'), 'export const step = () => 1;\n');
    writeFileSync(join(root, 'src/ui/widget.ts'), 'export const w = 1;\n');
    writeFileSync(join(root, 'src/audio/sfx.ts'), 'export const s = 1;\n');
    writeFileSync(join(root, 'src/app/hudStore.ts'), 'export type Hud = { tick: number };\nexport const store = 1;\n');
    writeFileSync(join(root, 'src/platform/host.ts'), 'export const h = 1;\n');

    // 1. .constructor and parseFloat in sim/ and content/
    writeFileSync(
      join(root, 'src/sim/badDeterminism.ts'),
      [
        'export const a = ({}).constructor;',
        "export const b = ({})['constructor'];",
        "export const c = parseFloat('1.5');",
        "export const d = Number.parseFloat('2.5');",
      ].join('\n') + '\n',
    );
    writeFileSync(
      join(root, 'src/content/badContent.ts'),
      [
        'export const a = ([] as unknown[]).constructor;',
        "export const b = parseFloat('3.5');",
        "export const c = Number.parseFloat('4.5');",
      ].join('\n') + '\n',
    );

    // 2. render/ importing ui, audio, app, platform (value and type-only)
    writeFileSync(
      join(root, 'src/render/badRender.ts'),
      [
        "import { w } from '@ui/widget';",
        "import type { Hud } from '@app/hudStore';",
        "import { s } from '@audio/sfx';",
        "import { h } from '@platform/host';",
        'export const use = [w, s, h] as unknown as Hud;',
      ].join('\n') + '\n',
    );

    // 3. platform/ value-importing mutable sim module
    writeFileSync(
      join(root, 'src/platform/badPlatform.ts'),
      "import { step } from '@sim/step';\nexport const run = () => step();\n",
    );

    // 4. ui/ value-importing app/
    writeFileSync(
      join(root, 'src/ui/badUi.ts'),
      "import { store } from '@app/hudStore';\nexport const v = store;\n",
    );

    // 5. Bare 'src/...' and '/src/...' root-relative imports caught for boundaries & cycles
    writeFileSync(
      join(root, 'src/sim/badRootSpec.ts'),
      [
        "import { w } from 'src/ui/widget';",
        "import { h } from '/src/platform/host';",
        'export const leak = [w, h];',
      ].join('\n') + '\n',
    );
    writeFileSync(join(root, 'src/app/cycleA.ts'), "import { b } from 'src/app/cycleB';\nexport const a = () => b;\n");
    writeFileSync(join(root, 'src/app/cycleB.ts'), "import { a } from '/src/app/cycleA';\nexport const b = () => a;\n");

    const result = check(root);
    expect(result.status).toBe(1);
    const err = result.stderr;
    // .constructor & parseFloat
    expect(err).toContain('src/sim/badDeterminism.ts:1:');
    expect(err).toContain('[SIM_BANNED_CONSTRUCTOR]');
    expect(err).toContain('src/sim/badDeterminism.ts:2:');
    expect(err).toContain('src/sim/badDeterminism.ts:3:');
    expect(err).toContain('src/sim/badDeterminism.ts:4:');
    expect(err).toContain('[SIM_BANNED_FLOAT_PARSE]');
    expect(err).toContain('src/content/badContent.ts:1:');
    expect(err).toContain('src/content/badContent.ts:2:');
    expect(err).toContain('src/content/badContent.ts:3:');
    // render leaks
    expect(err).toContain('src/render/badRender.ts:1:');
    expect(err).toContain('src/render/badRender.ts:2:');
    expect(err).toContain('src/render/badRender.ts:3:');
    expect(err).toContain('src/render/badRender.ts:4:');
    expect(err).toContain('[RENDER_LAYER_LEAK]');
    // platform mutable sim leak
    expect(err).toContain('src/platform/badPlatform.ts:1:');
    expect(err).toContain('[READONLY_CONSUMER]');
    // ui value import of app
    expect(err).toContain('src/ui/badUi.ts:1:');
    expect(err).toContain('[UI_LAYER_LEAK]');
    // bare src/ and /src/ boundary & cycle detection
    expect(err).toContain('src/sim/badRootSpec.ts:1:');
    expect(err).toContain('src/sim/badRootSpec.ts:2:');
    expect(err).toContain('[ESM_VALUE_CYCLE]');

    // Clean check: allowed type-only ui -> app and platform -> readonly/type sim pass cleanly.
    rmSync(join(root, 'src/sim/badDeterminism.ts'));
    rmSync(join(root, 'src/content/badContent.ts'));
    rmSync(join(root, 'src/render/badRender.ts'));
    rmSync(join(root, 'src/sim/badRootSpec.ts'));
    rmSync(join(root, 'src/app/cycleA.ts'));
    rmSync(join(root, 'src/app/cycleB.ts'));
    writeFileSync(
      join(root, 'src/platform/badPlatform.ts'),
      "import { X } from '@sim/constants';\nimport type { step } from '@sim/step';\nexport type S = typeof step;\nexport const ok = X;\n",
    );
    writeFileSync(
      join(root, 'src/ui/badUi.ts'),
      "import type { Hud } from '@app/hudStore';\nexport type LocalHud = Hud;\n",
    );
    const clean = check(root);
    expect(clean.status, clean.stderr).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('rejects template subscripts, destructuring constructor/parseFloat, Reflect, import() types, and cross-layer import.meta.glob', () => {
  const root = mkdtempSync(join(tmpdir(), 'fs-boundaries-r6-'));
  try {
    mkdirSync(join(root, 'scripts'));
    copyFileSync('scripts/check-boundaries.mjs', join(root, 'scripts/check-boundaries.mjs'));
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
    for (const dir of ['sim', 'content', 'render', 'platform', 'ui', 'app']) {
      mkdirSync(join(root, 'src', dir), { recursive: true });
    }
    writeFileSync(join(root, 'src/app/hudStore.ts'), 'export type Hud = { tick: number };\n');
    writeFileSync(join(root, 'src/ui/widget.ts'), 'export const w = 1;\n');
    writeFileSync(join(root, 'src/sim/step.ts'), 'export const step = () => 1;\n');

    const simBypassLines = [
      'export const f1 = (x: object) => (x as Record<string, unknown>)[`constructor`];',
      'export const f2 = (fn: () => void) => { const { constructor: C } = fn; return C; };',
      'export const f3 = (fn: () => void) => { const { constructor } = fn; return constructor; };',
      "export const f4 = (fn: () => void) => Reflect.get(fn, 'constructor');",
      "export const f5 = (s: string) => Number['parseFloat'](s);",
      'export const f6 = () => { const { parseFloat: pf } = Number; return pf; };',
      "export const f7 = (a: string, b: string) => a['localeCompare'](b);",
      'export const f8 = (n: number) => (n as unknown as Record<string, () => string>)[`toLocaleString`]();',
    ];
    writeFileSync(join(root, 'src/sim/r6Bypass.ts'), simBypassLines.join('\n') + '\n');
    writeFileSync(join(root, 'src/content/r6Bypass.ts'), simBypassLines.join('\n') + '\n');

    writeFileSync(
      join(root, 'src/render/r6Leak.ts'),
      [
        "export type LeakedHud = import('@app/hudStore').Hud;",
        "export const uiModules = import.meta.glob('../ui/*.ts');",
        "export const uiModulesArr = import.meta.glob(['../ui/*.ts']);",
      ].join('\n') + '\n',
    );
    writeFileSync(
      join(root, 'src/platform/r6Leak.ts'),
      "export const simModules = import.meta.glob('../sim/*.ts');\n",
    );

    const result = check(root);
    expect(result.status).toBe(1);
    const err = result.stderr;
    for (const file of ['src/sim/r6Bypass.ts', 'src/content/r6Bypass.ts']) {
      for (let i = 1; i <= simBypassLines.length; i++) {
        expect(err, `${file}:${i}`).toContain(`${file}:${i}:`);
      }
    }
    expect(err).toContain('src/render/r6Leak.ts:1:');
    expect(err).toContain('src/render/r6Leak.ts:2:');
    expect(err).toContain('src/render/r6Leak.ts:3:');
    expect(err).toContain('[RENDER_LAYER_LEAK]');
    expect(err).toContain('src/platform/r6Leak.ts:1:');
    expect(err).toContain('[READONLY_CONSUMER]');

    // Clean check: render/ globbing assets/sprites/** remains allowed.
    rmSync(join(root, 'src/sim/r6Bypass.ts'));
    rmSync(join(root, 'src/content/r6Bypass.ts'));
    rmSync(join(root, 'src/platform/r6Leak.ts'));
    mkdirSync(join(root, 'src/render/sprites'), { recursive: true });
    rmSync(join(root, 'src/render/r6Leak.ts'));
    writeFileSync(
      join(root, 'src/render/sprites/okGlob.ts'),
      "export const assets = import.meta.glob('../../../assets/sprites/*/*.json', { import: 'default' });\n",
    );
    const clean = check(root);
    expect(clean.status, clean.stderr).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
