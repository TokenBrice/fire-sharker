import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkWebBundle, MAX_STARTUP_GZIP_BYTES } from '../../scripts/check-web-bundle.mjs';
import viteConfig, { stripTilesetBuildMetadataPlugin } from '../../vite.config';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const tempDirs: string[] = [];

function makeFixture(files: Record<string, string>, pkgOverride?: Record<string, unknown>): { rootDir: string; distDir: string } {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-web-bundle-'));
  tempDirs.push(rootDir);
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(rootDir, 'package.json'),
    JSON.stringify(pkgOverride ?? { name: 'fixture', dependencies: { react: '^19.0.0' } }),
    'utf8',
  );
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(distDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return { rootDir, distDir };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-web-bundle guard & CI/build hardening (P5-C)', () => {
  it('makes circular warnings fatal in Rolldown and forwards other warnings', () => {
    const options = viteConfig.build?.rolldownOptions;
    expect(options?.checks?.circularDependency).toBe(true);
    const onwarn = options?.onwarn;
    if (!onwarn) throw new Error('Missing Rolldown warning handler');
    const warn = vi.fn();
    expect(() => onwarn({ code: 'CIRCULAR_DEPENDENCY', message: 'a -> b -> a' }, warn)).toThrow('a -> b -> a');
    expect(() => onwarn({ message: 'Circular chunk: a -> b -> a' }, warn)).toThrow('Circular chunk');
    const other = { code: 'OTHER', message: 'Unrelated warning' };
    onwarn(other, warn);
    expect(warn).toHaveBeenCalledExactlyOnceWith(other);
  });

  it('rejects static cycles within lazy chunks, including re-exports and nested paths', () => {
    const result = checkWebBundle(makeFixture({
      'index.html': '<script type="module" src="./assets/index.js"></script>',
      'assets/index.js': 'import("./a.js")',
      'assets/a.js': 'export * from "./sub/b.js?hash"',
      'assets/sub/b.js': 'import "../a.js#again"',
    }));
    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toContain('Circular chunk dependency:');
    expect(result.violations[0]).toContain('a.js');
    expect(result.violations[0]).toContain('b.js');
  });

  it('allows shared dependencies and cycles broken by dynamic import', () => {
    const result = checkWebBundle(makeFixture({
      'index.html': '<script type="module" src="./assets/index.js"></script>',
      'assets/index.js': 'import "./shared.js"; import "./a.js";',
      'assets/a.js': 'import "./shared.js"; import("./index.js")',
      'assets/shared.js': 'export {}',
    }));
    expect(result.violations).toEqual([]);
  });

  it.each([
    '<html></html>',
    '<!--\n<script type="module" src="./assets/index.js"></script>\n-->',
    '<script src="assets/index.js"></script>',
    '<script type="module" src="https://example.com/index.js"></script>',
    '<link rel="modulepreload" href="./assets/index.js">',
    '<script type="module" data-src="./assets/index.js"></script>',
  ])('requires an active local module script in %s', html => {
    const result = checkWebBundle(makeFixture({ 'index.html': html, 'assets/index.js': 'export {}' }));
    expect(result.violations.join('\n')).toContain('local <script type="module"');
  });

  it('rejects root-absolute assets even alongside a valid entry', () => {
    const result = checkWebBundle(makeFixture({
      'index.html': '<script type="module" src="/assets/index.js"></script><script type="module" src="assets/other.js"></script>',
      'assets/index.js': '', 'assets/other.js': '',
    }));
    expect(result.violations).toContain("dist/index.html references root-absolute asset '/assets/index.js'");
  });

  it('normalizes relative references, counts UTF-8 bytes and follows multi-token link relations', () => {
    const files = {
      'index.html': `<!-- <link href="missing.css" rel="stylesheet"> -->
        <script type = 'module' src = "assets/index.js"></script>
        <link rel = "preload STYLESHEET" href = 'assets/site.css'>
        <link rel="preload  modulepreload" href="assets/helper.js">`,
      'assets/index.js': 'console.log("火🦈")',
      'assets/site.css': 'body{font-family:"é"}',
      'assets/helper.js': 'export {}',
    };
    const result = checkWebBundle(makeFixture(files));
    expect(result.violations).toEqual([]);
    expect(result.startupFiles.map(file => file.ref)).toEqual(Object.keys(files).map(file => './' + file));
    expect(result.bytesScanned).toBe(Buffer.byteLength(Object.values(files).join('')));
    const tight = checkWebBundle({ ...makeFixture(files), maxStartupGzipBytes: result.startupGzipBytes - 1 });
    expect(tight.violations.join('\n')).toContain('exceeds ceiling');
  });

  it('rejects bare Node builtins and eager sprite packs reached from a relative entry', () => {
    const result = checkWebBundle(makeFixture({
      'index.html': '<script type = "module" src = "assets/index.js"></script>',
      'assets/index.js': "import 'fs'; import('fs/promises'); import './pack-core-a.js';",
      'assets/pack-core-a.js': 'export {}',
    }));
    const errors = result.violations.join('\n');
    expect(errors).toContain("server-only import 'fs'");
    expect(errors).toContain("server-only import 'fs/promises'");
    expect(errors).toContain("eagerly loads async chunk 'pack-core-a.js'");
  });

  it('checks for renamed async chunk groups in CLI builds only', () => {
    const fixture = makeFixture({
      'index.html': '<script type="module" src="./index.js"></script>',
      'index.js': 'export {}',
      'assets/renamed-abc.js': 'export {}',
      'assets/ui-combat-abc.css': '',
    });
    expect(checkWebBundle(fixture).ok).toBe(true);
    const script = 'scripts/check-web-bundle.mjs';
    fs.mkdirSync(path.join(fixture.rootDir, 'scripts'));
    fs.copyFileSync(path.join(repoRoot, script), path.join(fixture.rootDir, script));
    fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(fixture.rootDir, 'node_modules'), 'junction');
    const run = spawnSync(process.execPath, [script], { cwd: fixture.rootDir, encoding: 'utf8' });
    expect(run.status).toBe(1);
    for (const group of ['pixi', 'render-shared', 'render-core', 'render-bakery', 'render-terrain', 'ui-online', 'ui-combat', 'audio-tracks', 'pack-']) {
      expect(run.stderr).toContain(`missing expected async chunk group '${group}'`);
    }
  });

  it('checks for async chunk groups through requireAsyncGroups without a CLI run', () => {
    const groups = ['pixi', 'render-shared', 'render-core', 'render-bakery', 'render-terrain', 'ui-online', 'ui-combat', 'audio-tracks', 'pack-'];
    const files = (names: string[]) => makeFixture({
      'index.html': '<script type="module" src="./index.js"></script>',
      'index.js': 'export {}',
      ...Object.fromEntries(names.map((name) => [`assets/${name.replace(/-$/, '')}-abc.js`, 'export {}'])),
    });
    expect(checkWebBundle({ ...files(groups), requireAsyncGroups: true }).violations).toEqual([]);
    expect(checkWebBundle({ ...files(groups.slice(1)), requireAsyncGroups: true }).violations).toEqual(["dist/ missing expected async chunk group 'pixi'"]);
    expect(checkWebBundle({ ...files([]), requireAsyncGroups: true }).violations).toHaveLength(groups.length);
    expect(checkWebBundle({ ...files([]), requireAsyncGroups: false }).ok).toBe(true);
  });

  it('passes a clean fixture and allows ws:// / wss:// URLs without false positives', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': `<!doctype html><html><head>
        <link rel="icon" href="./favicon.svg" />
        <script type="module" src="./assets/index-abc.js"></script>
        <link rel="modulepreload" href="./assets/react-def.js" />
        <link rel="stylesheet" href="./assets/index-ghi.css" />
      </head><body></body></html>`,
      'favicon.svg': '<svg></svg>',
      'assets/index-abc.js': 'const url = "wss://relay.example.com/coop"; console.log("ws://localhost:4173", url);',
      'assets/react-def.js': 'export const r = 1;',
      'assets/index-ghi.css': 'body{margin:0}',
    });
    const res = checkWebBundle({ rootDir, distDir, postStrip: true });
    expect(res.ok, res.violations.join('\n')).toBe(true);
    expect(res.startupFiles.length).toBe(4);
    expect(res.startupGzipBytes).toBeGreaterThan(0);
    expect(res.startupGzipBytes).toBeLessThan(MAX_STARTUP_GZIP_BYTES);
  });

  it('catches server-only ws and node:* leaks in JS chunks', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': '<!doctype html><script type="module" src="./assets/index-a.js"></script>',
      'assets/index-a.js': 'import fs from "node:fs"; import WebSocket from "ws"; console.log(fs, WebSocket);',
    });
    const res = checkWebBundle({ rootDir, distDir });
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.includes('node:'))).toBe(true);
    expect(res.violations.some((v) => v.includes('ws'))).toBe(true);
  });

  it('catches missing local HTML assets and forbidden eager startup modulepreloads', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': `<!doctype html><head>
        <link rel="icon" href="./missing-icon.png" />
        <script type="module" src="./assets/index-a.js"></script>
        <link rel="modulepreload" href="./assets/pixi-123.js" />
        <link rel="modulepreload" href="./assets/ui-combat-456.js" />
        <link rel="modulepreload" href="./assets/render-shared-789.js" />
      </head>`,
      'assets/index-a.js': 'console.log(1);',
      'assets/render-shared-789.js': 'export const r = 1;',
      'assets/pixi-123.js': 'export const p = 1;',
      'assets/ui-combat-456.js': 'export const c = 1;',
    });
    const res = checkWebBundle({ rootDir, distDir });
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.includes('./missing-icon.png'))).toBe(true);
    expect(res.violations.some((v) => v.includes('pixi-123.js'))).toBe(true);
    expect(res.violations.some((v) => v.includes('ui-combat-456.js'))).toBe(true);
    expect(res.violations.some((v) => v.includes('render-shared-789.js'))).toBe(true);
  });

  it('R5-Astra #8: detects side-effect ws/node:* imports, ws/* subpaths, and arbitrary node:* builtins via AST without string false positives', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': '<!doctype html><script type="module" src="./assets/index-a.js"></script>',
      'assets/index-a.js': [
        'import "ws";',
        'import "node:fs";',
        'import { EventEmitter } from "node:events";',
        'export { default } from "ws/lib/websocket.js";',
        'console.log(EventEmitter);',
      ].join('\n'),
    });
    const res = checkWebBundle({ rootDir, distDir });
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.includes("'ws'"))).toBe(true);
    expect(res.violations.some((v) => v.includes("'node:fs'"))).toBe(true);
    expect(res.violations.some((v) => v.includes("'node:events'"))).toBe(true);
    expect(res.violations.some((v) => v.includes("'ws/lib/websocket.js'"))).toBe(true);

    // String literals mentioning server-like syntax must not trigger false positives.
    const cleanFixture = makeFixture({
      'index.html': '<!doctype html><script type="module" src="./assets/index-clean.js"></script>',
      'assets/index-clean.js': 'const doc = `import "ws"; import { EventEmitter } from "node:events";`; console.log(doc);',
    });
    const cleanRes = checkWebBundle(cleanFixture);
    expect(cleanRes.ok, cleanRes.violations.join('\n')).toBe(true);
  });

  it('R5-Astra #9: traverses static import/export edges from entry scripts, catches unpreloaded forbidden chunks, accounts for their gzip bytes, and ignores dynamic import()', () => {
    const bigPayload = 'export const payload = "' + 'FIRE_SHARKER_'.repeat(500) + '";';
    const { rootDir, distDir } = makeFixture({
      'index.html': '<!doctype html><script type="module" src="./assets/index-entry.js"></script>',
      'assets/index-entry.js': [
        'import { helper } from "./shared-helper.js";',
        'export const lazyOnly = () => import("./ui-combat-lazy.js");',
        'console.log(helper);',
      ].join('\n'),
      'assets/shared-helper.js': 'import { payload } from "./pixi-demo.js"; export const helper = payload;',
      'assets/pixi-demo.js': bigPayload,
      'assets/ui-combat-lazy.js': 'export const combat = 1;',
    });
    const res = checkWebBundle({ rootDir, distDir });
    expect(res.ok).toBe(false);
    // Catches static transitive import of ./pixi-demo.js even without <link rel="modulepreload">.
    expect(res.violations.some((v) => v.includes('pixi-demo.js') && v.includes("'pixi'"))).toBe(true);
    // Does NOT flag dynamic import("./ui-combat-lazy.js") as eager startup.
    expect(res.violations.some((v) => v.includes('ui-combat-lazy.js'))).toBe(false);
    // Accounts for every transitively static-imported chunk in startupFiles & startupGzipBytes.
    const refs = res.startupFiles.map((f) => f.ref);
    expect(refs).toContain('./assets/shared-helper.js');
    expect(refs).toContain('./assets/pixi-demo.js');
    expect(refs).not.toContain('./assets/ui-combat-lazy.js');
    const pixiEntry = res.startupFiles.find((f) => f.ref === './assets/pixi-demo.js');
    expect(pixiEntry?.gzipBytes ?? 0).toBeGreaterThan(0);
    expect(res.startupGzipBytes).toBe(res.startupFiles.reduce((sum, f) => sum + f.gzipBytes, 0));
  });

  it('enforces the startup gzip ceiling and --post-strip source map ban', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': '<!doctype html><script type="module" src="./assets/index-a.js"></script><link rel="stylesheet" href="./assets/a.css" />',
      'assets/index-a.js': 'export const x = 1;\n//# sourceMappingURL=index-a.js.map\n',
      'assets/index-a.js.map': '{"version":3}',
      'assets/a.css': 'body{}\n/*# sourceMappingURL=a.css.map */\n',
    });
    const preStripTight = checkWebBundle({ rootDir, distDir, maxStartupGzipBytes: 10 });
    expect(preStripTight.ok).toBe(false);
    expect(preStripTight.violations.some((v) => v.includes('exceeds ceiling'))).toBe(true);

    const postStripFail = checkWebBundle({ rootDir, distDir, postStrip: true });
    expect(postStripFail.ok).toBe(false);
    expect(postStripFail.violations.some((v) => v.includes('.map'))).toBe(true);
    expect(postStripFail.violations.some((v) => v.includes('sourceMappingURL='))).toBe(true);
  });

  it('pins packageManager and 0.9.0 version in package.json, pnpm caching + --post-strip in pages.yml, and Tauri sourcemap opt-out in vite.config.ts', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      readonly version: string;
      readonly packageManager?: string;
    };
    expect(pkg.version).toBe('0.9.0');
    expect(pkg.packageManager).toBe('pnpm@10.28.2');

    const pagesYml = fs.readFileSync(path.join(repoRoot, '.github/workflows/pages.yml'), 'utf8');
    const setup = pagesYml.indexOf('uses: actions/setup-node@');
    const install = pagesYml.indexOf('npm install --global ' + pkg.packageManager);
    expect(setup).toBeGreaterThan(-1);
    expect(install).toBeGreaterThan(setup);
    expect(pagesYml.indexOf('cache: pnpm')).toBeGreaterThan(install);
    expect(pagesYml.indexOf('pnpm install --frozen-lockfile')).toBeGreaterThan(install);
    expect(pagesYml).toContain('node scripts/check-web-bundle.mjs --post-strip');

    const viteCfg = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('TAURI_ENV_PLATFORM');
    expect(viteCfg).toContain('strip-tileset-build-metadata');
    expect(viteCfg).toContain('Content-Security-Policy');
  });
});

describe('production artifact transforms', () => {
  it('removes build fields only from hashed tileset assets, keeping runtime data', () => {
    const plugin = stripTilesetBuildMetadataPlugin();
    expect(plugin.apply).toBe('build');
    const raw = JSON.stringify({ names: [], sources: [], palette: {}, generator: 'g', image: 'kit.png', tiles: 'abc', colors: [1] });
    const bundle = {
      'assets/tileset-abc.json': { type: 'asset', source: Buffer.from(raw) },
      'tileset-def.json': { type: 'asset', source: raw },
      'assets/other.json': { type: 'asset', source: raw },
      'tileset-untouched.json': { type: 'asset', source: '{ "tiles": [] }' },
      'tileset-chunk.json': { type: 'chunk', source: raw },
    };
    const hook = plugin.generateBundle;
    if (typeof hook !== 'function') throw new Error('Missing bundle hook');
    Reflect.apply(hook, {}, [{}, bundle, false]);
    const expected = JSON.stringify({ tiles: 'abc', colors: [1] });
    expect(bundle['assets/tileset-abc.json'].source).toBe(expected);
    expect(bundle['tileset-def.json'].source).toBe(expected);
    expect(bundle['assets/other.json'].source).toBe(raw);
    expect(bundle['tileset-untouched.json'].source).toBe('{ "tiles": [] }');
    expect(bundle['tileset-chunk.json'].source).toBe(raw);
  });

  it.each([undefined, 'linux'])('injects CSP only for the web (TAURI_ENV_PLATFORM=%s)', async platform => {
    vi.stubEnv('TAURI_ENV_PLATFORM', platform);
    vi.resetModules();
    const { webCspMetaPlugin } = await import('../../vite.config');
    const plugin = webCspMetaPlugin();
    expect(plugin.apply).toBe('build');
    const hook = plugin.transformIndexHtml;
    if (typeof hook !== 'function') throw new Error('Missing HTML hook');
    const html = '<html><head></head></html>';
    const result = await Reflect.apply(hook, {}, [html, {}]);
    expect(result).toEqual(platform ? html : {
      html,
      tags: [{
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: expect.stringContaining("default-src 'self'") },
        injectTo: 'head-prepend',
      }],
    });
  });

  function stripPages(rootDir: string) {
    const pages = fs.readFileSync(path.join(repoRoot, '.github/workflows/pages.yml'), 'utf8');
    const strip = /node -e '([\s\S]+?)'/.exec(pages);
    if (!strip) throw new Error('Missing Pages strip step');
    expect(strip.index).toBeGreaterThan(pages.indexOf('run: pnpm build'));
    expect(pages.indexOf('check-web-bundle.mjs --post-strip')).toBeGreaterThan(strip.index);
    execFileSync(process.execPath, ['-e', strip[1]!], { cwd: rootDir });
  }

  it('strips only trailing source maps from Pages scripts and styles before verification', () => {
    const { rootDir, distDir } = makeFixture({
      'index.html': '<script type="module" src="./assets/index.js"></script>',
      'assets/index.js': 'const a=1;\r\n//# sourceMappingURL=index.js.map\r\n  //@ sourceMappingURL=second.map\r\n',
      'assets/index.js.map': '{}',
      'assets/deep/lib.mjs': 'export default 2;\n//@sourceMappingURL=data:application/json;base64,AA==',
      'assets/other.cjs': 'module.exports=3;\n/*# sourceMappingURL=other.cjs.map\n*/',
      'a.css': 'body{}/*@ sourceMappingURL=a.css.map */',
    });
    stripPages(rootDir);
    const read = (file: string) => fs.readFileSync(path.join(distDir, file), 'utf8');
    expect(read('assets/index.js')).toBe('const a=1;');
    expect(read('assets/deep/lib.mjs')).toBe('export default 2;');
    expect(read('assets/other.cjs')).toBe('module.exports=3;');
    expect(read('a.css')).toBe('body{}');
    expect(checkWebBundle({ rootDir, distDir, postStrip: true }).violations).toEqual([]);
  });

  it.each([
    ['a string', 'const msg = "//# sourceMappingURL=abc"; globalThis.loaded=true;', '\n//# sourceMappingURL=index.js.map\n'],
    ['a line between statements', 'let a=1\n//# sourceMappingURL=b.map\nlet b=2\n', ''],
    ['a block between statements', 'let a=1\n/*# sourceMappingURL=b.map */\nlet b=2', '\n/*# sourceMappingURL=index.js.map */'],
    ['an inline JS comment', 'const a=1;//# sourceMappingURL=index.js.map\n', ''],
  ])('preserves sourceMappingURL in %s and fails Pages verification', (_, code, trailer) => {
    const { rootDir, distDir } = makeFixture({
      'index.html': '<script type="module" src="./index.js"></script>',
      'index.js': code + trailer,
    });
    stripPages(rootDir);
    const out = fs.readFileSync(path.join(distDir, 'index.js'), 'utf8');
    expect(out).toBe(code);
    expect(() => new Function(out)).not.toThrow();
    const result = checkWebBundle({ rootDir, distDir, postStrip: true });
    expect(result.ok).toBe(false);
    expect(result.violations.some(v => v.includes('sourceMappingURL='))).toBe(true);
  });
});
