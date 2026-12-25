import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

interface WebBundleCheckResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
  readonly textFilesCount: number;
  readonly bytesScanned: number;
  readonly startupGzipBytes: number;
  readonly startupFiles: readonly { readonly ref: string; readonly rawBytes: number; readonly gzipBytes: number }[];
}

interface WebBundleModule {
  readonly MAX_STARTUP_GZIP_BYTES: number;
  readonly checkWebBundle: (options?: {
    readonly rootDir?: string;
    readonly distDir?: string;
    readonly postStrip?: boolean;
    readonly maxStartupGzipBytes?: number;
  }) => WebBundleCheckResult;
}

const { checkWebBundle, MAX_STARTUP_GZIP_BYTES } = (await import(
  new URL('../../scripts/check-web-bundle.mjs', import.meta.url).href
)) as WebBundleModule;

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
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-web-bundle guard & CI/build hardening (P5-C)', () => {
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
      </head>`,
      'assets/index-a.js': 'console.log(1);',
      'assets/pixi-123.js': 'export const p = 1;',
      'assets/ui-combat-456.js': 'export const c = 1;',
    });
    const res = checkWebBundle({ rootDir, distDir });
    expect(res.ok).toBe(false);
    expect(res.violations.some((v) => v.includes('./missing-icon.png'))).toBe(true);
    expect(res.violations.some((v) => v.includes('pixi-123.js'))).toBe(true);
    expect(res.violations.some((v) => v.includes('ui-combat-456.js'))).toBe(true);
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

  it('pins packageManager in package.json (keeping version 0.1.0), pnpm caching + --post-strip in pages.yml, and Tauri sourcemap opt-out in vite.config.ts', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      readonly version: string;
      readonly packageManager?: string;
    };
    expect(pkg.version).toBe('0.1.0');
    expect(pkg.packageManager).toBe('pnpm@10.28.2');

    const pagesYml = fs.readFileSync(path.join(repoRoot, '.github/workflows/pages.yml'), 'utf8');
    expect(pagesYml).toContain('cache: pnpm');
    expect(pagesYml).toContain('node scripts/check-web-bundle.mjs --post-strip');

    const viteCfg = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('TAURI_ENV_PLATFORM');
    expect(viteCfg).toContain('strip-tileset-build-metadata');
    expect(viteCfg).toContain('Content-Security-Policy');
  });
});
