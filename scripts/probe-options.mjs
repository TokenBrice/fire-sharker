import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import pathAliases from './path-aliases.mjs';

// Read the live catalog with Node's TypeScript support, including for --list.
// Resolve extensionless imports only while loading it, never during Vite SSR.
export async function loadProbeCatalog() {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const [prefix] = specifier.split('/', 1);
      if (Object.hasOwn(pathAliases, prefix)) {
        specifier = pathToFileURL(pathAliases[prefix] + specifier.slice(prefix.length)).href;
      } else if (!specifier.startsWith('.')) {
        return next(specifier, context);
      }
      const base = new URL(specifier, context.parentURL).href;
      if (existsSync(new URL(base + '.ts'))) return next(base + '.ts', context);
      if (existsSync(new URL(base + '/index.ts'))) return next(base + '/index.ts', context);
      return next(specifier, context);
    },
  });
  try {
    const { catalog, defaults } = await import('../tests/sim/bots/buildProbe.ts');
    const { CONTENT_REGISTRY } = await import('../src/content/registry.ts');
    const orders = { core: CONTENT_REGISTRY.sectorOrder, classic: CONTENT_REGISTRY.classicSectorOrder };
    return { catalog, defaults, orders };
  } finally {
    hooks.deregister();
  }
}

export async function withSimViteServer(run) {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    resolve: { alias: pathAliases },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'error',
  });
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

export class UsageError extends Error {}

export function parseOptions(args, options) {
  let parsed;
  try {
    // pnpm forwards the separator to package scripts.
    parsed = parseArgs({ args: args[0] === '--' ? args.slice(1) : args, options, tokens: true });
  } catch (err) {
    throw new UsageError(`${err.message}\nValid flags: ${Object.keys(options).map(key => '--' + key).join(', ')}`);
  }
  const seen = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new UsageError(`Use --${token.name} once.`);
    seen.add(token.name);
  }
  const { values } = parsed;
  if (values.list && seen.size !== 1) throw new UsageError('Use --list alone.');
  return values;
}

export function choice(flag, value, choices) {
  if (!choices.includes(value)) throw new UsageError(`Invalid ${flag} ${JSON.stringify(value)}. Valid values: ${choices.join(', ')}.`);
  return value;
}

export function integer(flag, value, min, max) {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new UsageError(`Invalid ${flag} ${JSON.stringify(value)}. Use a decimal integer from ${min} to ${max}.`);
  }
  return n;
}
