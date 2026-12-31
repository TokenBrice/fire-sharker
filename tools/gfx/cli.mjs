// Entry-point guard and flag validation shared by the offline generators. Many of them overwrite committed art, so a
// typo or an unsupported `--check` has to stop the run before it reaches a writer.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * First problem with `argv` under `spec`, or null. `flags` take no value, `values` require one and `optional` may take
 * one, both written `--flag value`. `inline` lists the flags the tool reads as `--flag=value`; that form is refused for
 * every other flag, because a tool that looks for `--flag` would silently ignore it. Positional arguments are refused
 * unless `positionals` is set. A bare `--` (pnpm's separator) is ignored. `check` accepts a read-only `--check` on its own
 * only, for builders whose other flags select a different, writing mode.
 */
export function flagProblem(argv, { check = false, flags = [], values = [], optional = [], inline = [], positionals = false } = {}) {
  if (check && argv.includes('--check')) {
    return argv.every((arg) => arg === '--check' || arg === '--') ? null : '--check takes no other arguments';
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--' || flags.includes(arg)) continue;
    const [, name, value] = /^(--[^=]+)=(.*)$/s.exec(arg) ?? [];
    if (value && inline.includes(name)) continue;
    if (values.includes(name) || optional.includes(name)) return `write ${name} <value>, not ${arg}`;
    const next = argv[i + 1];
    const hasValue = next !== undefined && !next.startsWith('--');
    if (values.includes(arg)) {
      if (!hasValue) return `${arg} needs a value`;
      i++;
    } else if (optional.includes(arg)) {
      if (hasValue) i++;
    } else if (inline.includes(name ?? arg)) {
      return `${name ?? arg} needs a value: write ${name ?? arg}=<value>`;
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
