/**
 * Replay round-trip assertions shared by the sim suites.
 *
 * `verifyReplay` is a pure function of the `ReplayFileV4` it is given. Once both codecs are proven to return a file
 * strictly equal to the recording, re-simulating each copy would replay the same input stream, so the expensive
 * re-simulation runs once, on the FSHK-decoded file.
 */
import { CONTENT_REGISTRY } from '@content/registry';
import {
  buildWorldFromLaunchSpec,
  decodeReplayBinary,
  decodeReplayJson,
  encodeReplayBinary,
  encodeReplayJson,
  verifyReplay,
  type ReplayFileV4,
  type ReplayVerifyResult,
} from '@sim/replay';
import { stepWorld } from '@sim/step';
import { applyDraftCommandToWorld } from '@sim/systems/progression';
import { expect } from 'vitest';

/** Re-simulates `replay` from tick 0 with the live step / world / draft functions (mirrors `GameController.verifyReplay`). */
export function verifyRecorded(replay: ReplayFileV4): ReplayVerifyResult {
  return verifyReplay(
    replay,
    (world, p1, p2) => stepWorld(world, p1, p2, CONTENT_REGISTRY, { maxSectorIndex: replay.launchSpec.maxSectorIndex }),
    (file) => buildWorldFromLaunchSpec(file.launchSpec, CONTENT_REGISTRY, file.contentHash),
    (world, cmd) => applyDraftCommandToWorld(world, cmd, CONTENT_REGISTRY),
    CONTENT_REGISTRY.contentHash,
  );
}

export interface DecodedReplays {
  readonly fromJson: ReplayFileV4;
  readonly fromBinary: ReplayFileV4;
}

/** Both codecs return a file strictly equal to `replay`, and that file re-simulates cleanly to its `finalStateHash`. */
export function expectReplayRoundTrips(
  replay: ReplayFileV4,
  label: string,
  verify: (file: ReplayFileV4) => ReplayVerifyResult = verifyRecorded,
): DecodedReplays {
  const fromJson = decodeReplayJson(encodeReplayJson(replay));
  const fromBinary = decodeReplayBinary(encodeReplayBinary(replay));
  expect(fromJson, `${label} JSON round-trip`).toStrictEqual(replay);
  expect(fromBinary, `${label} FSHK round-trip`).toStrictEqual(replay);
  expect(verify(fromBinary), `${label} verifyReplay`).toEqual({
    ok: true,
    mismatchTick: -1,
    expectedHash: replay.finalStateHash,
    actualHash: replay.finalStateHash,
  });
  return { fromJson, fromBinary };
}
