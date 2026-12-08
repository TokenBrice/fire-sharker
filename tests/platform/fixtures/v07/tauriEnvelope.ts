// Desktop `fire_sharker_store.json` envelopes exactly as `serializeFileStore` (format 2) and
// `serializeFileStoreV3` (format 3) in the retired pre-v0.7 `src/platform/storage.ts` wrote them. Envelope keys map
// onto record keys: `squadron` ↔ `squadron_save`, `checkpoint` ↔ `run_checkpoint`,
// `backupV1` ↔ `squadron_save_backup_v1`, `backupV2` ↔ `squadron_save_backup_v2`.
import { FILE_STORE_FORMAT_VERSIONS_LEGACY } from '../../../../src/platform/storageV4';
import { FIXTURE_CONTENT_HASH, LEGACY_SIM_SCHEMA_V04, buildV2RunCheckpoint, buildV3RunCheckpoint } from './checkpoints';
import { buildV1SquadronSave, buildV2SquadronSave, buildV3SquadronSave } from './squadronSaves';

/** Legacy desktop envelope versions (pinned locally; the v0.7 build only upgrades them via `storageV4`). */
export const FILE_STORE_FORMAT_VERSION = 2 as const;
export const FILE_STORE_FORMAT_VERSION_V3 = 3 as const;
if (!FILE_STORE_FORMAT_VERSIONS_LEGACY.includes(FILE_STORE_FORMAT_VERSION) || !FILE_STORE_FORMAT_VERSIONS_LEGACY.includes(FILE_STORE_FORMAT_VERSION_V3)) {
  throw new Error('tauriEnvelope fixtures: legacy envelope versions drifted from storageV4');
}

/** `{ formatVersion: 2, squadron, checkpoint, backupV1 }` — written by desktop v1.0 / v0.3 builds. */
export interface TauriFileStoreV2Envelope {
  readonly formatVersion: typeof FILE_STORE_FORMAT_VERSION;
  readonly squadron: unknown;
  readonly checkpoint: unknown;
  readonly backupV1: unknown;
}

/** `{ formatVersion: 3, squadron, checkpoint, backupV1, backupV2 }` — written by desktop v0.4+ builds. */
export interface TauriFileStoreV3Envelope {
  readonly formatVersion: typeof FILE_STORE_FORMAT_VERSION_V3;
  readonly squadron: unknown;
  readonly checkpoint: unknown;
  readonly backupV1: unknown;
  readonly backupV2: unknown;
}

export interface TauriEnvelopeOverrides {
  readonly squadron?: unknown;
  readonly checkpoint?: unknown;
  readonly backupV1?: unknown;
  readonly backupV2?: unknown;
}

function pick(overrides: TauriEnvelopeOverrides, key: keyof TauriEnvelopeOverrides, fallback: unknown): unknown {
  return Object.hasOwn(overrides, key) ? overrides[key] : fallback;
}

/** v0.4 desktop: V2 save, its pre-upgrade V1 backup, and a V2 checkpoint mid-run. */
export function buildTauriFileStoreV2Envelope(overrides: TauriEnvelopeOverrides = {}): TauriFileStoreV2Envelope {
  return {
    formatVersion: FILE_STORE_FORMAT_VERSION,
    squadron: pick(overrides, 'squadron', buildV2SquadronSave()),
    checkpoint: pick(
      overrides,
      'checkpoint',
      buildV2RunCheckpoint({ simSchemaVersion: LEGACY_SIM_SCHEMA_V04, contentHash: FIXTURE_CONTENT_HASH }),
    ),
    backupV1: pick(overrides, 'backupV1', buildV1SquadronSave()),
  };
}

/** v0.5 desktop: V3 save, both legacy read-only backups, and a not-yet-retired v0.4 checkpoint. */
export function buildTauriFileStoreV3Envelope(overrides: TauriEnvelopeOverrides = {}): TauriFileStoreV3Envelope {
  return {
    formatVersion: FILE_STORE_FORMAT_VERSION_V3,
    squadron: pick(overrides, 'squadron', buildV3SquadronSave()),
    checkpoint: pick(
      overrides,
      'checkpoint',
      buildV3RunCheckpoint({ simSchemaVersion: LEGACY_SIM_SCHEMA_V04, contentHash: FIXTURE_CONTENT_HASH }),
    ),
    backupV1: pick(overrides, 'backupV1', buildV1SquadronSave()),
    backupV2: pick(overrides, 'backupV2', buildV2SquadronSave()),
  };
}

export type TauriFileStoreEnvelope = TauriFileStoreV2Envelope | TauriFileStoreV3Envelope;

export function serializeTauriEnvelope(envelope: TauriFileStoreEnvelope): string {
  return JSON.stringify(envelope);
}
