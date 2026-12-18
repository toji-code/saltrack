#[tauri::command]
fn get_platform_info() -> serde_json::Value {
    serde_json::json!({
        "runtime": "tauri",
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "storageEngine": "sqlcipher-pending-phase-1.2"
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_platform_info])
        .run(tauri::generate_context!())
        .expect("error while running SalTrack desktop application");
}
