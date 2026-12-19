mod db;
mod keychain;

#[tauri::command]
fn get_platform_info() -> serde_json::Value {
    serde_json::json!({
        "runtime": "tauri",
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "storageEngine": "sqlcipher-ipc-scaffolded"
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            keychain::keychain_get_dek,
            keychain::keychain_set_dek,
            keychain::keychain_delete_dek,
            db::db_init,
            db::db_query,
            db::db_execute,
            db::db_transaction,
            db::db_export_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SalTrack desktop application");
}
