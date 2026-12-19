import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const check = (cwd: string) => spawnSync(process.execPath, ['scripts/check-boundaries.mjs'], { cwd, encoding: 'utf8' });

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
