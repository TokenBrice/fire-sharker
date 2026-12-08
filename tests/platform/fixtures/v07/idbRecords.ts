// Bare IndexedDB `records` object-store contents keyed exactly as the pre-v0.7 legacy adapters
// wrote them (`squadron_save`, `run_checkpoint`, `squadron_save_backup_v1`, `squadron_save_backup_v2`),
// paired with the DB version a real device would still be sitting on.
import {
  LEGACY_SQUADRON_BACKUP_V1_KEY as SQUADRON_BACKUP_V1_KEY,
  LEGACY_SQUADRON_BACKUP_V2_KEY as SQUADRON_BACKUP_V2_KEY,
  LEGACY_SQUADRON_SAVE_KEY as SQUADRON_SAVE_KEY,
  RUN_CHECKPOINT_KEY,
} from '../../../../src/platform/storageV4';
import type { CheckpointSeed } from './checkpoints';
import { buildV1RunCheckpoint, buildV2RunCheckpoint, buildV3RunCheckpoint } from './checkpoints';
import { buildV1SquadronSave, buildV2SquadronSave, buildV3SquadronSave } from './squadronSaves';

export interface IdbRecordSet {
  /** `indexedDB.open(STORAGE_DB_NAME, idbVersion)` to seed before opening HEAD's V3 adapter. */
  readonly idbVersion: 1 | 2 | 3;
  readonly records: Readonly<Record<string, unknown>>;
}

/** DB v1: raw V1 save + V1 checkpoint (the genuine v1.0 upgrade path). */
export function buildV1IdbRecords(seed: CheckpointSeed): IdbRecordSet {
  return {
    idbVersion: 1,
    records: {
      [SQUADRON_SAVE_KEY]: buildV1SquadronSave(),
      [RUN_CHECKPOINT_KEY]: buildV1RunCheckpoint(seed),
    },
  };
}

/** DB v2: V2 save + preserved V1 backup + V2 checkpoint (the genuine v0.4 upgrade path). */
export function buildV2IdbRecords(seed: CheckpointSeed): IdbRecordSet {
  return {
    idbVersion: 2,
    records: {
      [SQUADRON_SAVE_KEY]: buildV2SquadronSave(),
      [SQUADRON_BACKUP_V1_KEY]: buildV1SquadronSave(),
      [RUN_CHECKPOINT_KEY]: buildV2RunCheckpoint(seed),
    },
  };
}

/** DB v3: V3 save + both legacy backups + a live V3 checkpoint (what v0.5 devices carry today). */
export function buildV3IdbRecords(seed: CheckpointSeed): IdbRecordSet {
  return {
    idbVersion: 3,
    records: {
      [SQUADRON_SAVE_KEY]: buildV3SquadronSave(),
      [SQUADRON_BACKUP_V1_KEY]: buildV1SquadronSave(),
      [SQUADRON_BACKUP_V2_KEY]: buildV2SquadronSave(),
      [RUN_CHECKPOINT_KEY]: buildV3RunCheckpoint(seed),
    },
  };
}
