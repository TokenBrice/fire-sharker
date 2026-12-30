// Entry-point guard and flag validation shared by the offline generators. Many of them overwrite committed art, so a
// typo or an unsupported `--check` has to stop the run before it reaches a writer.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * First problem with `argv` under `spec`, or null. `flags` take no value, `values` require one and `optional` may take
 * one (`--flag value` or `--flag=value`; the tool decides which form it reads). Positional arguments are refused unless `positionals` is set. A bare `--` (pnpm's separator) is ignored.
 */
export function flagProblem(argv, { flags = [], values = [], optional = [], positionals = false } = {}) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--' || flags.includes(arg)) continue;
    const inline = /^(--[^=]+)=./.exec(arg);
    if (inline && (values.includes(inline[1]) || optional.includes(inline[1]))) continue;
    const next = argv[i + 1];
    const hasValue = next !== undefined && !next.startsWith('--');
    if (values.includes(arg)) {
      if (!hasValue) return `${arg} needs a value`;
      i++;
    } else if (optional.includes(arg)) {
      if (hasValue) i++;
    } else if (arg.startsWith('-')) {
      return arg === '--check' ? '--check is not supported by this tool (it always writes)' : `unknown flag ${arg}`;
    } else if (!positionals) return `unexpected argument ${arg}`;
  }
  return null;
}

/**
 * True when the module at `metaUrl` is the script being run, so importing it has no side effects. With a `spec`, a
 * direct run whose arguments do not fit exits 2 before the caller does any work.
 */
export function isMain(metaUrl, spec) {
  if (resolve(process.argv[1] ?? '') !== fileURLToPath(metaUrl)) return false;
  const problem = spec && flagProblem(process.argv.slice(2), spec);
  if (problem) {
    console.error(`${fileURLToPath(metaUrl).split('/').pop()}: ${problem}`);
    process.exit(2);
  }
  return true;
}
