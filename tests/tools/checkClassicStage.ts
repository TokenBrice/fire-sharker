import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from 'vitest';

const build = fileURLToPath(new URL('../../tools/tilegen/stage/build.mjs', import.meta.url));
const run = promisify(execFile);

/** Run the shipping generator in Node. The CLI checks every output byte and
 * exits nonzero on any difference. Also require all three expected outputs. */
export async function check(stage: string): Promise<void> {
  const { stdout } = await run(process.execPath, [build, stage, '--check']);
  expect(stdout.trim().split(/\r?\n/).sort()).toEqual([
    `identical assets/maps/${stage}.json`,
    `identical assets/tiles/${stage}/tileset.json`,
    `identical assets/tiles/${stage}/tileset.png`,
  ]);
}
