//! Fire Sharker desktop shell: single-instance guard plus the three store commands
//! consumed by `src/platform/tauriBridge.ts` (the web app has zero Tauri npm deps).

mod storage;

use std::sync::Arc;
use tauri::{Manager, State};

use storage::StoreLock;

#[tauri::command]
async fn fs_store_read(lock: State<'_, Arc<StoreLock>>) -> Result<Option<String>, String> {
    let lock = Arc::clone(lock.inner());
    tauri::async_runtime::spawn_blocking(move || lock.read())
        .await
        .map_err(|e| format!("store read task failed: {e}"))?
}

#[tauri::command]
async fn fs_store_write_atomic(lock: State<'_, Arc<StoreLock>>, payload: String) -> Result<(), String> {
    let lock = Arc::clone(lock.inner());
    tauri::async_runtime::spawn_blocking(move || lock.write_atomic(&payload))
        .await
        .map_err(|e| format!("store write task failed: {e}"))?
}

#[tauri::command]
async fn fs_export_file(
    lock: State<'_, Arc<StoreLock>>,
    filename: String,
    contents: String,
) -> Result<String, String> {
    let lock = Arc::clone(lock.inner());
    tauri::async_runtime::spawn_blocking(move || lock.export_file(&filename, &contents))
        .await
        .map_err(|e| format!("export file task failed: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.webview_windows().values().next() {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Arc::new(StoreLock::new(dir)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_store_read,
            fs_store_write_atomic,
            fs_export_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fire Sharker");
}
