//! Crash-safe JSON store behind `fs_store_read` / `fs_store_write_atomic` / `fs_export_file`.
//!
//! One process-wide mutex serializes every read/modify/replace cycle. The primary
//! file is replaced through `NamedTempFile::persist` (a same-volume rename,
//! `MoveFileExW` on Windows) only after the temp file is fsynced, so the disk
//! always holds either the old or the new complete document — never a torn write.
//! Errors are surfaced as `Err(String)` so the TypeScript `FileTxStore` rolls back
//! its in-memory candidate instead of publishing a write the disk never acknowledged.

use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde_json::{Map, Value};
use tempfile::NamedTempFile;

pub const STORE_FILE_NAME: &str = "fire_sharker_store.json";
const BACKUP_SUFFIX: &str = ".bak";
const EXPORTS_DIR_NAME: &str = "exports";
const MAX_STORE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_EXPORT_BYTES: u64 = 32 * 1024 * 1024;
const MAX_EXPORT_NAME_BYTES: usize = 128;
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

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
        let _guard = self.lock()?;
        let name = sanitize_basename(filename)?;
        export_file(&self.dir, &name, contents)
    }

    /// Serializes read/modify/replace cycles across every command invocation.
    fn lock(&self) -> Result<MutexGuard<'_, ()>, String> {
        self.writer.lock().map_err(|_| "store lock poisoned by an earlier panic".to_string())
    }
}

/// A positive integer as JavaScript sees it: `5`, `5.0` and `5e0` are the same number there, so all
/// three must read as the same version here. Fractions are not versions.
fn json_positive_safe_int(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| *n > 0).or_else(|| {
        v.as_f64()
            .filter(|f| f.is_finite() && *f >= 1.0 && f.fract() == 0.0 && *f <= MAX_SAFE_INTEGER)
            .map(|f| f as u64)
    })
}

/// Mirror decodeFileStoreV4: raw saves and exports are valid migration inputs.
/// A newer version must reach the TypeScript rollback guard intact.
fn is_valid_store(raw: &str) -> bool {
    parse_object(raw).is_some_and(|doc| is_valid_doc(&doc))
}

fn parse_object(raw: &str) -> Option<Map<String, Value>> {
    match serde_json::from_str(raw) {
        Ok(Value::Object(doc)) => Some(doc),
        _ => None,
    }
}

fn versioned(record: &Value) -> bool {
    record.get("schemaVersion").and_then(json_positive_safe_int).is_some()
}

fn format_version(doc: &Map<String, Value>) -> Option<u64> {
    doc.get("formatVersion").and_then(json_positive_safe_int)
}

fn is_valid_doc(doc: &Map<String, Value>) -> bool {
    if let Some(version) = doc.get("formatVersion") {
        let Some(version) = json_positive_safe_int(version) else { return false };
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
    doc.get("schemaVersion").and_then(json_positive_safe_int).is_some()
}

/// The parsed primary when it is a v4 envelope whose only invalid record is `profile`.
fn damaged_profile_envelope(raw: &str) -> Option<Map<String, Value>> {
    let mut doc = parse_object(raw)?;
    if format_version(&doc) != Some(4) {
        return None;
    }
    let slot = doc.get_mut("profile").filter(|profile| !profile.is_null() && !versioned(profile))?;
    let damaged = slot.take();
    if !is_valid_doc(&doc) {
        return None;
    }
    doc.insert("profile".to_string(), damaged);
    Some(doc)
}

/// The save record of a validated store. The TypeScript codec migrates any known version found under
/// `profile`, so a backup from before the v4 envelope still counts.
fn take_saved_profile(mut doc: Map<String, Value>) -> Option<Value> {
    if doc.contains_key("formatVersion") {
        return ["profile", "squadron"]
            .iter()
            .find_map(|key| doc.remove(*key).filter(|record| !record.is_null()));
    }
    if doc.get("format").and_then(Value::as_str) == Some("fire_sharker_save") {
        return doc.remove("save");
    }
    Some(Value::Object(doc))
}

/// Read-only recovery for a primary with nothing wrong but its `profile`. Nothing is written here: the
/// next TypeScript commit makes the result durable, and `write_atomic` never promotes this primary.
///
/// A healthy backup supplies the profile, the damaged one moves to `profileCorrupt`, and the primary keeps
/// its checkpoint because it was always written after the backup. Without such a backup the primary is
/// returned untouched, so TypeScript archives the profile, resets it and tells the player.
fn recover_damaged_profile(raw: String, mut doc: Map<String, Value>, backup: StoredDoc) -> String {
    let StoredDoc::Text(bak) = backup else { return raw };
    let Some(mut bak_doc) = parse_object(&bak).filter(is_valid_doc) else { return raw };
    let bak_format = format_version(&bak_doc);
    if bak_format.is_some_and(|version| version > 4) {
        // Unknown layout: it must reach the TypeScript rollback guard intact.
        return bak;
    }
    let bak_checkpoint = bak_format.and_then(|_| bak_doc.remove("checkpoint"));
    let Some(profile) = take_saved_profile(bak_doc) else { return raw };
    if let Some(damaged) = doc.insert("profile".to_string(), profile) {
        doc.insert("profileCorrupt".to_string(), damaged);
    }
    if doc.get("checkpoint").is_none_or(Value::is_null) {
        doc.insert("checkpoint".to_string(), bak_checkpoint.unwrap_or(Value::Null));
    }
    Value::Object(doc).to_string()
}

enum StoredDoc {
    Missing,
    InvalidUtf8,
    Text(String),
}

/// `Ok(false)` when nothing exists at `path`. Symlinks, directories, FIFOs and devices are errors:
/// following one could read, replace or block on something outside the data directory.
fn is_regular_file(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_file() => Ok(true),
        Ok(_) => Err(format!("refusing to use {}: not a regular file", path.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("failed to inspect {}: {e}", path.display())),
    }
}

fn check_size(what: &str, len: u64, cap: u64) -> Result<(), String> {
    if len > cap {
        return Err(format!("{what} is larger than the {cap}-byte limit"));
    }
    Ok(())
}

/// Reads a store file, distinguishing a missing file and corrupt non-UTF-8 bytes from
/// unexpected I/O errors so callers can fall back to `.bak`. The read itself is bounded,
/// so a file that grows after it was opened cannot exhaust memory.
fn read_optional(path: &Path) -> Result<StoredDoc, String> {
    if !is_regular_file(path)? {
        return Ok(StoredDoc::Missing);
    }
    let failed = |e: std::io::Error| format!("failed to read {}: {e}", path.display());
    let file = match File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(StoredDoc::Missing),
        Err(e) => return Err(failed(e)),
    };
    let mut bytes = Vec::new();
    file.take(MAX_STORE_BYTES + 1).read_to_end(&mut bytes).map_err(failed)?;
    check_size(&path.display().to_string(), bytes.len() as u64, MAX_STORE_BYTES)?;
    Ok(String::from_utf8(bytes).map_or(StoredDoc::InvalidUtf8, StoredDoc::Text))
}

fn backup_path(primary: &Path) -> PathBuf {
    let mut name = primary.file_name().unwrap_or_default().to_os_string();
    name.push(BACKUP_SUFFIX);
    primary.with_file_name(name)
}

/// Best-effort directory-entry durability (POSIX only; Windows has no portable equivalent).
///
/// It runs after the file was fsynced and atomically renamed into place, so the new document is
/// already the one every reader sees. Failing here must not fail the write: the caller would roll
/// `FileTxStoreV4.committedJson` back to a document the disk no longer holds. At worst a power loss
/// brings back the previous complete file, so a failure is only logged.
#[cfg(unix)]
fn sync_dir(dir: &Path) {
    if let Err(e) = File::open(dir).and_then(|d| d.sync_all()) {
        eprintln!("warning: could not sync directory {}: {e}", dir.display());
    }
}

#[cfg(not(unix))]
fn sync_dir(_dir: &Path) {}

/// Only when both primary and `.bak` are absent is it a fresh install (`Ok(None)`).
/// A missing or corrupt (including non-UTF-8) primary recovers from the validated
/// `.bak`; if `.bak` is corrupt or absent when primary is damaged, the error is
/// surfaced so the caller never mistakes a damaged store for an empty one.
/// A primary that is damaged only in its `profile` keeps its other records: see `recover_damaged_profile`.
fn read_store(dir: &Path) -> Result<Option<String>, String> {
    let primary = dir.join(STORE_FILE_NAME);
    let backup = backup_path(&primary);
    let stored = match read_optional(&primary)? {
        StoredDoc::Text(raw) => match damaged_profile_envelope(&raw) {
            Some(doc) => return Ok(Some(recover_damaged_profile(raw, doc, read_optional(&backup)?))),
            None => StoredDoc::Text(raw),
        },
        other => other,
    };
    match stored {
        StoredDoc::Text(raw) if is_valid_store(&raw) => Ok(Some(raw)),
        StoredDoc::Missing => match read_optional(&backup)? {
            StoredDoc::Text(bak) if is_valid_store(&bak) => Ok(Some(bak)),
            StoredDoc::Missing => Ok(None),
            StoredDoc::Text(_) | StoredDoc::InvalidUtf8 => {
                Err(format!("store is missing and backup is corrupt: {}", backup.display()))
            }
        },
        StoredDoc::Text(_) | StoredDoc::InvalidUtf8 => match read_optional(&backup)? {
            StoredDoc::Text(bak) if is_valid_store(&bak) => Ok(Some(bak)),
            StoredDoc::Missing => {
                Err(format!("store is corrupt and no backup exists: {}", primary.display()))
            }
            StoredDoc::Text(_) | StoredDoc::InvalidUtf8 => Err(format!(
                "store and backup are both corrupt: {} and {}",
                primary.display(),
                backup.display()
            )),
        },
    }
}

/// Primary temp file → fsync → atomic fsynced `.bak` replacement of the validated
/// primary → atomic primary replace → best-effort dir sync.
fn write_atomic(dir: &Path, payload: &str) -> Result<(), String> {
    check_size("store payload", payload.len() as u64, MAX_STORE_BYTES)?;
    if !is_valid_store(payload) {
        return Err("refusing to write a store payload with an invalid envelope".to_string());
    }
    fs::create_dir_all(dir).map_err(|e| format!("failed to create {}: {e}", dir.display()))?;
    let target = dir.join(STORE_FILE_NAME);
    // Write and fsync the new primary temp file first so a write failure never
    // disturbs either the existing primary or the last known-good backup.
    let mut temp = NamedTempFile::new_in(dir)
        .map_err(|e| format!("failed to create temp file in {}: {e}", dir.display()))?;
    temp.write_all(payload.as_bytes())
        .map_err(|e| format!("failed to write store payload: {e}"))?;
    temp.as_file()
        .sync_all()
        .map_err(|e| format!("failed to fsync store temp file: {e}"))?;
    // Only a validated primary is promoted to `.bak`, atomically via its own
    // fsynced temp file, so a corrupt or non-UTF-8 primary never overwrites `.bak`.
    if let StoredDoc::Text(existing) = read_optional(&target)? {
        if is_valid_store(&existing) {
            let backup = backup_path(&target);
            is_regular_file(&backup)?;
            let mut bak_temp = NamedTempFile::new_in(dir)
                .map_err(|e| format!("failed to create backup temp file in {}: {e}", dir.display()))?;
            bak_temp
                .write_all(existing.as_bytes())
                .map_err(|e| format!("failed to write backup payload: {e}"))?;
            bak_temp
                .as_file()
                .sync_all()
                .map_err(|e| format!("failed to fsync backup temp file: {e}"))?;
            bak_temp
                .persist(&backup)
                .map_err(|e| format!("failed to replace {}: {e}", backup.display()))?;
            sync_dir(dir);
        }
    }
    temp.persist(&target)
        .map_err(|e| format!("failed to replace {}: {e}", target.display()))?;
    sync_dir(dir);
    Ok(())
}

fn export_file(dir: &Path, name: &str, contents: &str) -> Result<String, String> {
    check_size("export", contents.len() as u64, MAX_EXPORT_BYTES)?;
    let exports = dir.join(EXPORTS_DIR_NAME);
    fs::create_dir_all(&exports).map_err(|e| format!("failed to create {}: {e}", exports.display()))?;
    let meta = fs::symlink_metadata(&exports)
        .map_err(|e| format!("failed to inspect {}: {e}", exports.display()))?;
    if !meta.file_type().is_dir() {
        return Err(format!("refusing to use {}: not a real directory", exports.display()));
    }
    let target = exports.join(name);
    is_regular_file(&target)?;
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

/// Windows also reserves the superscript digits `¹²³` after `COM` and `LPT`.
fn is_windows_reserved_stem(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").trim_end_matches(' ');
    let upper = stem.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") {
        return true;
    }
    upper
        .strip_prefix("COM")
        .or_else(|| upper.strip_prefix("LPT"))
        .is_some_and(|port| matches!(port, "¹" | "²" | "³") || matches!(port.as_bytes(), [b'1'..=b'9']))
}

/// Accepts a bare file name only, so the result is always written inside `exports/`. Path
/// separators, colons (drive / ADS), Windows-illegal characters, trailing dots/spaces, control
/// characters, Windows reserved device stems and names over `MAX_EXPORT_NAME_BYTES` are
/// rejected on every host so the rule is identical on Windows and POSIX.
fn sanitize_basename(filename: &str) -> Result<String, String> {
    // Trailing dots also cover the special names `.` and `..`.
    if filename.is_empty()
        || filename.len() > MAX_EXPORT_NAME_BYTES
        || filename.ends_with(['.', ' '])
        || filename.chars().any(|c| {
            c.is_control() || matches!(c, '<' | '>' | '"' | '|' | '?' | '*' | ':' | '/' | '\\')
        })
        || is_windows_reserved_stem(filename)
    {
        return Err(format!("export_file: unsafe file name {filename:?}"));
    }
    Ok(filename.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const V1: &str = r#"{"schemaVersion":1,"salvage":10}"#;
    const V2: &str = r#"{"schemaVersion":1,"salvage":20}"#;

    /// Owns the temp directory so it is deleted when the test ends.
    struct TestStore {
        store: StoreLock,
        _temp: tempfile::TempDir,
    }

    impl std::ops::Deref for TestStore {
        type Target = StoreLock;
        fn deref(&self) -> &StoreLock {
            &self.store
        }
    }

    fn temp_store() -> TestStore {
        let temp = tempfile::tempdir().unwrap();
        TestStore { store: StoreLock::new(temp.path().to_path_buf()), _temp: temp }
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
            "{}", r#"{"formatVersion":4}"#,
            r#"{"formatVersion":4,"checkpoint":"bad"}"#,
            r#"{"formatVersion":4,"profile":{},"checkpoint":"bad"}"#, r#"{"formatVersion":3,"profile":{}}"#,
            r#"{"formatVersion":"4","squadron":null}"#,
        ] {
            fs::write(&primary, bad).unwrap();
            assert_eq!(store.read(), Ok(Some(valid.to_string())));
            assert!(store.write_atomic(bad).is_err());
            store.write_atomic(V2).unwrap();
            assert_eq!(fs::read_to_string(backup_path(&primary)).unwrap(), valid);
        }
    }

    const DAMAGED: &str = r#"{"formatVersion":4,"profile":{"schemaVersion":"four","salvage":9},"checkpoint":{"schemaVersion":4,"runId":"new"},"squadron":null}"#;

    fn json(raw: &str) -> Value {
        serde_json::from_str(raw).unwrap()
    }

    fn read_json(store: &TestStore) -> Value {
        json(&store.read().unwrap().unwrap())
    }

    #[test]
    fn damaged_profile_without_a_healthy_backup_reaches_typescript_untouched() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let backup = backup_path(&primary);
        for profile in [r#"{"schemaVersion":"four"}"#, r#"{"schemaVersion":0}"#, "{}", "[]", r#""{\"schemaVer""#] {
            let raw = format!(r#"{{"formatVersion":4,"profile":{profile},"checkpoint":{{"schemaVersion":4}}}}"#);
            fs::write(&primary, &raw).unwrap();
            assert_eq!(store.read(), Ok(Some(raw)));
        }
        fs::write(&primary, DAMAGED).unwrap();
        // Corrupt, equally damaged, or holding no profile at all.
        for bad in ["{ torn", DAMAGED, r#"{"formatVersion":4,"profile":null,"checkpoint":null}"#] {
            fs::write(&backup, bad).unwrap();
            assert_eq!(store.read(), Ok(Some(DAMAGED.to_string())));
        }
        fs::write(&backup, b"\xff\xfe").unwrap();
        assert_eq!(store.read(), Ok(Some(DAMAGED.to_string())));
        assert_eq!(fs::read_to_string(&primary).unwrap(), DAMAGED);
    }

    #[test]
    fn damaged_profile_takes_the_backup_profile_and_keeps_the_newer_checkpoint() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let healthy = r#"{"formatVersion":4,"profile":{"schemaVersion":4,"salvage":7},"checkpoint":{"schemaVersion":4,"runId":"old"}}"#;
        fs::write(backup_path(&primary), healthy).unwrap();
        fs::write(&primary, DAMAGED).unwrap();
        let mut expected = json(DAMAGED);
        expected["profileCorrupt"] = expected["profile"].take();
        expected["profile"] = json(healthy)["profile"].take();
        assert_eq!(read_json(&store), expected);
        assert_eq!(expected["checkpoint"]["runId"], "new");
        // Reading changes nothing on disk.
        assert_eq!(fs::read_to_string(&primary).unwrap(), DAMAGED);

        // A primary without a checkpoint takes the backup's.
        for checkpoint in ["", r#","checkpoint":null"#] {
            fs::write(&primary, format!(r#"{{"formatVersion":4,"profile":[]{checkpoint}}}"#)).unwrap();
            let doc = read_json(&store);
            assert_eq!(doc["profile"]["salvage"], 7);
            assert_eq!(doc["checkpoint"]["runId"], "old");
            assert_eq!(doc["profileCorrupt"], json("[]"));
        }
    }

    #[test]
    fn damaged_profile_recovers_from_older_backup_formats_but_never_rewrites_a_newer_one() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        fs::write(&primary, DAMAGED).unwrap();
        for bak in [
            V1.to_string(),
            format!(r#"{{"format":"fire_sharker_save","save":{V1}}}"#),
            format!(r#"{{"formatVersion":3,"squadron":{V1},"checkpoint":null}}"#),
        ] {
            fs::write(backup_path(&primary), &bak).unwrap();
            let doc = read_json(&store);
            assert_eq!(doc["profile"], json(V1), "{bak}");
            assert_eq!(doc["checkpoint"]["runId"], "new");
        }
        let newer = r#"{"formatVersion":5,"vault":[1]}"#;
        fs::write(backup_path(&primary), newer).unwrap();
        assert_eq!(store.read(), Ok(Some(newer.to_string())));
    }

    #[test]
    fn a_damaged_profile_is_never_written_or_promoted_to_the_backup() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let backup = backup_path(&primary);
        store.write_atomic(V1).unwrap();
        assert!(store.write_atomic(DAMAGED).unwrap_err().contains("invalid envelope"));
        assert_eq!(fs::read_to_string(&primary).unwrap(), V1);

        store.write_atomic(V2).unwrap();
        fs::write(&primary, DAMAGED).unwrap();
        let recovered = store.read().unwrap().unwrap();
        store.write_atomic(&recovered).unwrap();
        assert_eq!(fs::read_to_string(&primary).unwrap(), recovered);
        assert_eq!(fs::read_to_string(&backup).unwrap(), V1);
        assert_eq!(store.read(), Ok(Some(recovered)));
    }

    #[test]
    fn non_object_payload_is_rejected_before_touching_disk() {
        let store = temp_store();
        assert!(store.write_atomic("[1,2]").is_err());
        assert!(store.write_atomic("null").is_err());
        assert_eq!(store.read(), Ok(None));
    }

    #[test]
    fn invalid_utf8_primary_recovers_from_backup_and_never_clobbers_it_on_write() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let backup = backup_path(&primary);
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        fs::write(&primary, b"\xff\xfe").unwrap();
        assert_eq!(store.read(), Ok(Some(V1.to_string())));
        store.write_atomic(V2).unwrap();
        assert_eq!(fs::read_to_string(&backup).unwrap(), V1);
        assert_eq!(store.read(), Ok(Some(V2.to_string())));
    }

    #[test]
    fn missing_primary_recovers_from_backup_and_errors_when_backup_is_corrupt() {
        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        let backup = backup_path(&primary);
        store.write_atomic(V1).unwrap();
        store.write_atomic(V2).unwrap();
        fs::remove_file(&primary).unwrap();
        assert_eq!(store.read(), Ok(Some(V1.to_string())));

        fs::write(&backup, "{ corrupt").unwrap();
        assert!(store.read().unwrap_err().contains("backup is corrupt"));

        fs::write(&backup, b"\xff\xfe").unwrap();
        assert!(store.read().unwrap_err().contains("backup is corrupt"));

        fs::remove_file(&backup).unwrap();
        assert_eq!(store.read(), Ok(None));
    }

    #[test]
    fn export_rejects_paths_and_writes_atomically() {
        let store = temp_store();
        let saved = store.export_file("passwd.json", "{}").unwrap();
        assert!(saved.ends_with(&format!("{EXPORTS_DIR_NAME}/passwd.json")), "{saved}");
        assert_eq!(fs::read_to_string(&saved).unwrap(), "{}");
        for bad in [
            "../../etc/passwd.json", "/etc/passwd.json", "a/b.json", "./a.json", "a.json/", "/",
            "..\\a.json", "\\\\host\\a.json",
            "", "  ", "..", ".", "a\\b.json", "C:evil.json", "ads:stream.json", "nul\u{0}.json",
        ] {
            assert!(store.export_file(bad, "{}").is_err(), "{bad:?} must be rejected");
        }
        assert_eq!(fs::read_dir(store.dir.join(EXPORTS_DIR_NAME)).unwrap().count(), 1);
    }

    #[test]
    fn export_rejects_windows_reserved_stems_illegal_chars_and_trailing_dots_or_spaces() {
        let store = temp_store();
        let reserved = [
            "CON", "con", "Con.json", "PRN", "prn.txt", "AUX", "aux.log", "NUL", "nul.json",
            "NUL.foo.bar", "CON .txt", "COM1", "com5.json", "COM9", "LPT1", "lpt4.txt",
            "LPT9.json", "CONIN$", "conout$.txt", "COM¹", "com².json", "COM³",
            "LPT¹.txt", "lpt²", "LPT³",
        ];
        for bad in reserved {
            assert!(store.export_file(bad, "{}").is_err(), "reserved stem {bad:?} must be rejected");
        }
        let illegal = [
            "a<b.json", "a>b.json", "a\"b.json", "a|b.json", "a?b.json", "a*b.json",
            "foo/", "foo/.", "replay.json.", "replay.json..", "replay.json ", "replay.json  ", "...",
        ];
        for bad in illegal {
            assert!(store.export_file(bad, "{}").is_err(), "illegal name {bad:?} must be rejected");
        }
        for ok in ["console.json", "null.json", "CONIN.json", "COM¹0.json", "COM0.json", "COM10.json", "LPT0.json", "LPT10.json"] {
            let saved = store.export_file(ok, "{}").unwrap();
            assert!(saved.ends_with(&format!("{EXPORTS_DIR_NAME}/{ok}")), "{saved}");
        }
    }

    #[test]
    fn whole_number_floats_are_versions_and_never_fall_back_to_an_older_backup() {
        for version in ["5", "5.0", "5e0", "4.0"] {
            for doc in [
                format!(r#"{{"formatVersion":{version},"profile":{{"schemaVersion":{version}}}}}"#),
                format!(r#"{{"format":"fire_sharker_save","save":{{"schemaVersion":{version}}}}}"#),
                format!(r#"{{"schemaVersion":{version}}}"#),
            ] {
                let store = temp_store();
                store.write_atomic(V1).unwrap();
                store.write_atomic(V2).unwrap();
                fs::write(store.dir.join(STORE_FILE_NAME), &doc).unwrap();
                assert_eq!(store.read(), Ok(Some(doc)));
            }
        }
        for bad in ["4.5", "0", "0.0", "-5.0", "0.5", "1e300", "\"5\"", "null"] {
            assert!(!is_valid_store(&format!(r#"{{"schemaVersion":{bad}}}"#)), "{bad}");
            assert!(!is_valid_store(&format!(r#"{{"formatVersion":{bad},"profile":{V1}}}"#)), "{bad}");
        }
    }

    #[test]
    fn write_recreates_a_missing_data_directory() {
        let store = temp_store();
        fs::remove_dir(&store.dir).unwrap();
        store.write_atomic(V1).unwrap();
        assert_eq!(store.read(), Ok(Some(V1.to_string())));
    }

    #[test]
    fn oversized_stores_and_exports_are_rejected() {
        let store = temp_store();
        store.write_atomic(V1).unwrap();
        // Whitespace padding keeps the JSON valid, so only the size can reject it.
        let at_cap = format!("{V2}{}", " ".repeat(MAX_STORE_BYTES as usize - V2.len()));
        let over_cap = format!("{at_cap} ");
        assert!(store.write_atomic(&over_cap).unwrap_err().contains("limit"));
        assert_eq!(store.read(), Ok(Some(V1.to_string())));
        store.write_atomic(&at_cap).unwrap();
        assert!(store.read() == Ok(Some(at_cap)));

        fs::write(store.dir.join(STORE_FILE_NAME), &over_cap).unwrap();
        assert!(store.read().unwrap_err().contains("limit"));

        let export = " ".repeat(MAX_EXPORT_BYTES as usize + 1);
        assert!(store.export_file("big.json", &export).unwrap_err().contains("limit"));
        assert!(!store.dir.join(EXPORTS_DIR_NAME).exists());
    }

    #[test]
    fn export_names_are_capped_at_128_bytes() {
        let store = temp_store();
        store.export_file(&"a".repeat(MAX_EXPORT_NAME_BYTES), "{}").unwrap();
        for bad in ["a".repeat(MAX_EXPORT_NAME_BYTES + 1), "a".repeat(300), "é".repeat(65)] {
            assert!(store.export_file(&bad, "{}").is_err(), "{} bytes", bad.len());
        }
    }

    #[test]
    fn directories_are_not_store_files() {
        let store = temp_store();
        fs::create_dir(store.dir.join(STORE_FILE_NAME)).unwrap();
        assert!(store.read().unwrap_err().contains("not a regular file"));
        assert!(store.write_atomic(V1).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_primary_backup_and_exports_are_rejected_and_their_targets_untouched() {
        use std::os::unix::fs::symlink;
        let outside = tempfile::tempdir().unwrap();
        let victim = outside.path().join("victim.json");
        fs::write(&victim, V1).unwrap();

        let store = temp_store();
        let primary = store.dir.join(STORE_FILE_NAME);
        symlink(&victim, &primary).unwrap();
        assert!(store.read().unwrap_err().contains("not a regular file"));
        assert!(store.write_atomic(V2).is_err());

        let store = temp_store();
        symlink(&victim, backup_path(&store.dir.join(STORE_FILE_NAME))).unwrap();
        assert!(store.read().unwrap_err().contains("not a regular file"));
        store.write_atomic(V2).unwrap();
        assert!(store.write_atomic(V2).is_err());

        let store = temp_store();
        symlink(outside.path(), store.dir.join(EXPORTS_DIR_NAME)).unwrap();
        assert!(store.export_file("victim.json", "{}").unwrap_err().contains("not a real directory"));

        let store = temp_store();
        store.export_file("other.json", "{}").unwrap();
        symlink(&victim, store.dir.join(EXPORTS_DIR_NAME).join("victim.json")).unwrap();
        assert!(store.export_file("victim.json", "{}").unwrap_err().contains("not a regular file"));

        assert_eq!(fs::read_to_string(&victim).unwrap(), V1);
    }
}
