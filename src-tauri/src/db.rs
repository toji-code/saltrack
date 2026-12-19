//! SQLite + SQLCipher (AES-256) Tauri IPC command scaffold for SalTrack.
//!
//! All 14 canonical tables match `docs/DATABASE_SCHEMA.md`.
//! When enabling native SQLCipher compilation, add `rusqlite` with feature
//! `bundled-sqlcipher-vendored-openssl` in `src-tauri/Cargo.toml` and execute:
//!   - `PRAGMA key = '<hex_dek>';`
//!   - `PRAGMA cipher_page_size = 4096;`
//!   - `PRAGMA foreign_keys = ON;`
//!   - `PRAGMA journal_mode = WAL;`

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const ALLOWED_TABLES: &[&str] = &[
    "companies",
    "financial_years",
    "roles_permissions",
    "users",
    "employees",
    "units",
    "rate_cards",
    "pay_cycles",
    "work_logs",
    "ledger_entries",
    "payout_splits",
    "audit_log",
    "backups_meta",
    "settings",
];

#[derive(Debug, Clone, Serialize)]
pub struct DbError {
    pub code: &'static str,
    pub message: String,
}

impl DbError {
    pub fn not_linked(op: &str) -> Self {
        Self {
            code: "SQLCIPHER_ENGINE_PENDING",
            message: format!(
                "Native SQLCipher engine for \"{op}\" is scaffolded and ready for rusqlite/sqlcipher crate linking."
            ),
        }
    }

    pub fn invalid_table(table: &str) -> Self {
        Self {
            code: "INVALID_TABLE",
            message: format!("Table \"{table}\" is not in SalTrack's 14 canonical schema tables."),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbInitRequest {
    pub db_path: String,
    pub hex_dek: String,
    pub create_pre_migration_backup: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbQueryRequest {
    pub table: String,
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbExecuteRequest {
    pub table: String,
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbTransactionStatement {
    pub table: String,
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DbTransactionRequest {
    pub statements: Vec<DbTransactionStatement>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbSnapshotResponse {
    pub schema_version: u32,
    pub exported_at_utc: String,
    pub tables: Value,
}

fn validate_table(table: &str) -> Result<(), DbError> {
    if ALLOWED_TABLES.contains(&table) {
        Ok(())
    } else {
        Err(DbError::invalid_table(table))
    }
}

/// Opens/initializes the SQLCipher AES-256 database using the unwrapped DEK.
#[tauri::command]
pub fn db_init(req: DbInitRequest) -> Result<Value, DbError> {
    if req.db_path.trim().is_empty() || req.hex_dek.trim().len() < 32 {
        return Err(DbError {
            code: "INVALID_INIT_PARAMS",
            message: "Database path and 256-bit hex DEK are required.".to_string(),
        });
    }
    Err(DbError::not_linked("db_init"))
}

/// Executes a parameterized read query against a validated canonical table.
#[tauri::command]
pub fn db_query(req: DbQueryRequest) -> Result<Vec<Value>, DbError> {
    validate_table(&req.table)?;
    Err(DbError::not_linked("db_query"))
}

/// Executes a parameterized write statement against a validated canonical table.
#[tauri::command]
pub fn db_execute(req: DbExecuteRequest) -> Result<usize, DbError> {
    validate_table(&req.table)?;
    Err(DbError::not_linked("db_execute"))
}

/// Executes multiple statements atomically inside a single SQLite BEGIN/COMMIT transaction.
#[tauri::command]
pub fn db_transaction(req: DbTransactionRequest) -> Result<usize, DbError> {
    for stmt in &req.statements {
        validate_table(&stmt.table)?;
    }
    Err(DbError::not_linked("db_transaction"))
}

/// Exports a consistent snapshot of all 14 tables for AES-GCM `.saltrack` backup encryption.
#[tauri::command]
pub fn db_export_snapshot(db_path: String) -> Result<DbSnapshotResponse, DbError> {
    if db_path.trim().is_empty() {
        return Err(DbError {
            code: "INVALID_DB_PATH",
            message: "Database path cannot be empty.".to_string(),
        });
    }
    Err(DbError::not_linked("db_export_snapshot"))
}
