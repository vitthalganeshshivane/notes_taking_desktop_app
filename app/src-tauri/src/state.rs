use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default)]
pub struct SessionTokens {
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
}

pub struct AppState {
    pub db: Mutex<Connection>,
    pub unlocked_dek: Mutex<Option<[u8; 32]>>,
    pub tokens: Mutex<SessionTokens>,
    pub data_dir: PathBuf,
    pub backup_dir: PathBuf,
    pub attachments_dir: PathBuf,
    pub is_syncing: Mutex<bool>,
    pub last_sync_error: Mutex<Option<String>>,
}
