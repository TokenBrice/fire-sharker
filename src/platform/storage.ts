// Fire Sharker v0.7 — canonical persistence entry point.
//
// The only persistence layer is `./storageV4` (`ProfileSaveV4` + `RunCheckpointV4`, IndexedDB DB v4 and
// the desktop envelope format 4). Legacy V1–V3 records are read exclusively by the pure, self-contained
// extractor inside `storageV4.ts` and preserved untouched as read-only archives.
export * from './storageV4';
