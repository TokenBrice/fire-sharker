// Run TypeScript 7 by package name: `typescript` 5.x (kept for its AST API) also claims node_modules/.bin/tsc.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// The package's exports map hides bin/tsc, so locate it next to package.json.
const root = dirname(createRequire(import.meta.url).resolve('typescript-7/package.json'));
const { error, status, signal } = spawnSync(process.execPath, [join(root, 'bin/tsc'), ...process.argv.slice(2)], { stdio: 'inherit' });
if (error) throw error;
if (signal) process.kill(process.pid, signal);
process.exitCode = status ?? 1;
