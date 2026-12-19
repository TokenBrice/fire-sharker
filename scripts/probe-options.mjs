import { parseArgs } from 'node:util';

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
