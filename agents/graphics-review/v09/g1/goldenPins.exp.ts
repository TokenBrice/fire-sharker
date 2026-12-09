// g1 copy of the f1 re-freeze helper: prints the golden finalStateHash of every Core sector / Classic stage exactly like
// tests/sim/determinism.test.ts (hex) plus CONTENT_HASH, to re-pin after verifying gameplay identity (goldenIdentity).
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { decodeReplayJson } from '@sim/replay';
import { generateSectorGoldenReplayJson } from '@bots/campaignBots';

it('goldenPins', () => {
  const ids = [...CONTENT_REGISTRY.sectorOrder, ...(CONTENT_REGISTRY.classicSectorOrder ?? [])];
  const out: Record<string, string> = { contentHash: String(CONTENT_REGISTRY.contentHash) };
  for (const id of ids) out[id] = '0x' + (decodeReplayJson(generateSectorGoldenReplayJson(id)).finalStateHash >>> 0).toString(16).padStart(8, '0');
  writeFileSync(process.env.EXP_OUT!, JSON.stringify(out, null, 1) + '\n');
});
