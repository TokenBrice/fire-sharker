// v0.7 Phase 0B — golden legacy persistence fixtures (V1 / V2 / V3 saves, run checkpoints,
// IndexedDB record sets, Tauri file-store envelopes, damaged & future records).
//
// Every builder is deterministic and returns a fresh JSON-clean object. `tests/platform/v07LegacyFixtures.test.ts`
// verifies each one against HEAD's `src/platform/storage.ts`; Phase 2A (`storageV4.test.ts`)
// imports these exact builders as golden V1–V3 → V4 upgrade inputs.
export * from './checkpoints';
export * from './common';
export * from './corrupt';
export * from './idbRecords';
export * from './legacyTypes';
export * from './squadronSaves';
export * from './tauriEnvelope';
