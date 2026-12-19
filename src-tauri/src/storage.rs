//! Crash-safe JSON store behind `fs_store_read` / `fs_store_write_atomic` / `fs_export_file`.
//!
//! One process-wide mutex serializes every read/modify/replace cycle. The primary
//! file is replaced through `NamedTempFile::persist` (a same-volume rename,
//! `MoveFileExW` on Windows) only after the temp file is fsynced, so the disk
//! always holds either the old or the new complete document — never a torn write.
//! Errors are surfaced as `Err(String)` so the TypeScript `FileTxStore` rolls back
//! its in-memory candidate instead of publishing a write the disk never acknowledged.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde_json::Value;
use tempfile::NamedTempFile;

pub const STORE_FILE_NAME: &str = "fire_sharker_store.json";
const BACKUP_SUFFIX: &str = ".bak";
const EXPORTS_DIR_NAME: &str = "exports";

/// Managed Tauri state: the resolved data directory plus the single-writer lock.
pub struct StoreLock {
    dir: PathBuf,
    writer: Mutex<()>,
}

impl StoreLock {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, writer: Mutex::new(()) }
    }

    pub fn read(&self) -> Result<Option<String>, String> {
        let _guard = self.lock()?;
        read_store(&self.dir)
    }

    pub fn write_atomic(&self, payload: &str) -> Result<(), String> {
        let _guard = self.lock()?;
        write_atomic(&self.dir, payload)
    }

    pub fn export_file(&self, filename: &str, contents: &str) -> Result<String, String> {
        sanitize_basename(filename).and_then(|name| export_file(&self.dir, &name, contents))
    }

    /// Serializes read/modify/replace cycles across every command invocation.
    fn lock(&self) -> Result<MutexGuard<'_, ()>, String> {
        self.writer.lock().map_err(|_| "store lock poisoned by an earlier panic".to_string())
    }
}

/// Mirror decodeFileStoreV4: raw saves and exports are valid migration inputs.
/// A newer version must reach the TypeScript rollback guard intact.
fn is_valid_store(raw: &str) -> bool {
    let Ok(Value::Object(doc)) = serde_json::from_str::<Value>(raw) else {
        return false;
    };
    let versioned = |record: &Value| {
        record.get("schemaVersion").and_then(Value::as_u64).is_some_and(|v| v > 0)
    };
    if let Some(version) = doc.get("formatVersion") {
        let Some(version) = version.as_u64() else { return false };
        if version > 4 {
            return true;
        }
        let keys = ["profile", "squadron", "checkpoint"];
        return version >= 2
            && keys.iter().any(|key| doc.contains_key(*key))
            && keys.iter().filter_map(|key| doc.get(*key)).all(|v| v.is_null() || versioned(v));
    }
    if doc.get("format").and_then(Value::as_str) == Some("fire_sharker_save") {
        return doc.get("save").is_some_and(versioned);
    }
    versioned(&Value::Object(doc))
}

/// `Ok(None)` only when `path` does not exist; any other read failure is surfaced.
fn read_optional(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(raw) => Ok(Some(raw)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("failed to read {}: {e}", path.display())),
    }
}

fn backup_path(primary: &Path) -> PathBuf {
    let mut name = primary.file_name().unwrap_or_default().to_os_string();
    name.push(BACKUP_SUFFIX);
    primary.with_file_name(name)
}

/// Directory-entry durability (POSIX only; Windows has no portable equivalent).
#[cfg(unix)]
fn sync_dir(dir: &Path) {
    let _ = File::open(dir).and_then(|d| d.sync_all());
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) {}

/// A missing primary is a fresh install. A corrupt primary recovers from the
/// validated `.bak`; if both are unreadable the error is surfaced so the caller
/// never mistakes a damaged store for an empty one and overwrites it.
fn read_store(dir: &Path) -> Result<Option<String>, String> {
    let primary = dir.join(STORE_FILE_NAME);
    let backup = backup_path(&primary);
    let Some(raw) = read_optional(&primary)? else {
        return Ok(None);
    };
    if is_valid_store(&raw) {
        return Ok(Some(raw));
    }
    match read_optional(&backup)? {
        Some(bak) if is_valid_store(&bak) => Ok(Some(bak)),
        Some(_) => Err(format!(
            "store and backup are both corrupt: {} and {}",
            primary.display(),
            backup.display()
        )),
        None => Err(format!("store is corrupt and no backup exists: {}", primary.display())),
    }
}

/// Temp file → fsync → back up the validated primary → atomic replace → dir sync.
fn write_atomic(dir: &Path, payload: &str) -> Result<(), String> {
    if !is_valid_store(payload) {
        return Err("refusing to write a store payload with an invalid envelope".to_string());
    }
    let target = dir.join(STORE_FILE_NAME);
    // Only a validated primary is promoted to `.bak`, so a corrupt primary never
    // overwrites the last known-good backup.
    if let Some(existing) = read_optional(&target)? {
        if is_valid_store(&existing) {
            fs::copy(&target, backup_path(&target))
                .map_err(|e| format!("failed to back up {}: {e}", target.display()))?;
        }
    }
    let mut temp = NamedTempFile::new_in(dir)
        .map_err(|e| format!("failed to create temp file in {}: {e}", dir.display()))?;
    temp.write_all(payload.as_bytes())
        .map_err(|e| format!("failed to write store payload: {e}"))?;
    temp.as_file()
        .sync_all()
        .map_err(|e| format!("failed to fsync store temp file: {e}"))?;
    temp.persist(&target)
        .map_err(|e| format!("failed to replace {}: {e}", target.display()))?;
    sync_dir(dir);
    Ok(())
}

fn export_file(dir: &Path, name: &str, contents: &str) -> Result<String, String> {
    let exports = dir.join(EXPORTS_DIR_NAME);
    fs::create_dir_all(&exports).map_err(|e| format!("failed to create {}: {e}", exports.display()))?;
    let target = exports.join(name);
    let mut temp = NamedTempFile::new_in(&exports)
        .map_err(|e| format!("failed to create temp file in {}: {e}", exports.display()))?;
    temp.write_all(contents.as_bytes())
        .map_err(|e| format!("failed to write export payload: {e}"))?;
    temp.as_file()
        .sync_all()
        .map_err(|e| format!("failed to fsync export temp file: {e}"))?;
    temp.persist(&target)
        .map_err(|e| format!("failed to replace {}: {e}", target.display()))?;
    sync_dir(&exports);
    Ok(target.to_string_lossy().into_owned())
}

/// Accepts a bare file name only. `Path::file_name` strips any directory component
/// so the result is always written inside `exports/`; backslashes, `:` (drive /
/// alternate data streams) and control characters are rejected on every host so the
/// rule is identical on Windows and POSIX.
fn sanitize_basename(filename: &str) -> Result<String, String> {
    let trimmed = filename.trim();
    match Path::new(trimmed).file_name().and_then(|s| s.to_str()) {
        Some(name)
            if !name.is_empty()
                && !trimmed.contains(['\\', ':'])
                && !name.chars().any(char::is_control) =>
        {
            Ok(name.to_string())
        }
        _ => Err(format!("export_file: unsafe file name {filename:?}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const V1: &str = r#"{"schemaVersion":1,"salvage":10}"#;
    const V2: &str = r#"{"schemaVersion":1,"salvage":20}"#;

    fn temp_store() -> StoreLock {
        StoreLock::new(tempfile::tempdir().unwrap().keep())
    }

    #[test]
    fn missing_primary_is_a_fresh_install() {
        let store = temp_store();
        assert_eq!(store.read(), Ok(None));
    }

    #[test]
    fn write_then_read_round_trips_and_keeps_previous_version_in_bak() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        assert_eq!(store.read(), Ok(Some(V2.to_string())));
        let backup = fs::read_to_string(store.dir.join(format!("{STORE_FILE_NAME}{BACKUP_SUFFIX}"))).unwrap();
        assert_eq!(backup, V1);
    }

    #[test]
    fn corrupt_primary_recovers_from_validated_backup() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        fs::write(store.dir.join(STORE_FILE_NAME), "{ torn write").unwrap();
        assert_eq!(store.read(), Ok(Some(V1.to_string())));
    }

    #[test]
    fn corrupt_primary_without_backup_is_an_error_not_a_wipe() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        fs::remove_file(store.dir.join(format!("{STORE_FILE_NAME}{BACKUP_SUFFIX}"))).unwrap();
        fs::write(store.dir.join(STORE_FILE_NAME), "not json").unwrap();
        assert!(store.read().unwrap_err().contains("no backup"));
    }

    #[test]
    fn corrupt_primary_and_backup_is_an_error_not_a_wipe() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        fs::write(store.dir.join(format!("{STORE_FILE_NAME}{BACKUP_SUFFIX}")), "{").unwrap();
        fs::write(store.dir.join(STORE_FILE_NAME), "]").unwrap();
        assert!(store.read().unwrap_err().contains("both corrupt"));
    }

    #[test]
    fn corrupt_primary_never_overwrites_the_good_backup() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        fs::write(store.dir.join(STORE_FILE_NAME), "garbage").unwrap();
        store.write_atomic(V2).unwrap();
        let backup = fs::read_to_string(store.dir.join(format!("{STORE_FILE_NAME}{BACKUP_SUFFIX}"))).unwrap();
        assert_eq!(backup, V1);
    }

    #[test]
    fn invalid_envelopes_never_replace_the_backup() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let valid = r#"{"formatVersion":4,"profile":{"schemaVersion":4},"checkpoint":null}"#;
        store.write_atomic(valid).unwrap();
        store.write_atomic(V2).unwrap();
        for bad in [
            "{}", r#"{"formatVersion":4}"#, r#"{"formatVersion":4,"profile":[]}"#,
            r#"{"formatVersion":4,"profile":{}}"#, r#"{"formatVersion":4,"checkpoint":"bad"}"#,
            r#"{"formatVersion":"4","squadron":null}"#,
        ] {
            fs::write(&primary, bad).unwrap();
            assert_eq!(store.read(), Ok(Some(valid.to_string())));
            assert!(store.write_atomic(bad).is_err());
            store.write_atomic(V2).unwrap();
            assert_eq!(fs::read_to_string(backup_path(&primary)).unwrap(), valid);
        }
    }

    #[test]
    fn non_object_payload_is_rejected_before_touching_disk() {
        let store = temp_store();
        assert!(store.write_atomic("[1,2]").is_err());
        assert!(store.write_atomic("null").is_err());
        assert_eq!(store.read(), Ok(None));
    }

    #[test]
    fn export_sanitizes_basename_and_writes_atomically() {
        let store = temp_store();
        let saved = store.export_file("../../etc/passwd.json", "{}").unwrap();
        assert!(saved.ends_with(&format!("{EXPORTS_DIR_NAME}/passwd.json")), "{saved}");
        assert_eq!(fs::read_to_string(&saved).unwrap(), "{}");
        for bad in ["", "  ", "..", ".", "a\\b.json", "C:evil.json", "ads:stream.json", "nul\u{0}.json"] {
            assert!(store.export_file(bad, "{}").is_err(), "{bad:?} must be rejected");
        }
        assert_eq!(fs::read_dir(store.dir.join(EXPORTS_DIR_NAME)).unwrap().count(), 1);
    }
}
