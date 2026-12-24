use chrono::Utc;
use rusqlite::{params, Connection};
use std::path::Path;
use uuid::Uuid;

pub fn open_and_migrate(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(|e| format!("Failed to open SQLite: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;",
    )
    .map_err(|e| e.to_string())?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;

    let has_v1: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM migrations WHERE version = 1)",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);

    if !has_v1 {
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                local_revision INTEGER NOT NULL DEFAULT 1,
                cloud_revision INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                content_json TEXT NOT NULL,
                content_text TEXT NOT NULL DEFAULT '',
                folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                is_archived INTEGER NOT NULL DEFAULT 0,
                is_conflict_copy INTEGER NOT NULL DEFAULT 0,
                conflict_of_id TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                local_revision INTEGER NOT NULL DEFAULT 1,
                cloud_revision INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                color TEXT NOT NULL DEFAULT '#007AFF',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                local_revision INTEGER NOT NULL DEFAULT 1,
                cloud_revision INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS note_tags (
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                PRIMARY KEY (note_id, tag_id)
            );
            CREATE TABLE IF NOT EXISTS attachments (
                id TEXT PRIMARY KEY,
                note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                local_path TEXT NOT NULL,
                storage_key TEXT,
                sha256 TEXT NOT NULL,
                created_at TEXT NOT NULL,
                deleted_at TEXT
            );
            CREATE TABLE IF NOT EXISTS preferences (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS account_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                user_id TEXT,
                email TEXT,
                display_name TEXT,
                server_url TEXT,
                last_sync_cursor INTEGER NOT NULL DEFAULT 0,
                last_sync_at TEXT,
                workspace_linked_at TEXT
            );
            CREATE TABLE IF NOT EXISTS sync_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                operation TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                idempotency_key TEXT NOT NULL UNIQUE,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tombstones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                entity_type TEXT NOT NULL,
                entity_id TEXT NOT NULL,
                deleted_at TEXT NOT NULL,
                synced INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS backups (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                file_path TEXT NOT NULL,
                type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                note_count INTEGER NOT NULL,
                sha256 TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
            CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted_at);
            CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);
            CREATE INDEX IF NOT EXISTS idx_sync_queue_entity ON sync_queue(entity_type, entity_id);
            ",
        )
        .map_err(|e| e.to_string())?;

        conn.execute(
            "INSERT INTO migrations (version, name, applied_at) VALUES (1, '001_initial', ?)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
    }

    let has_v2: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM migrations WHERE version = 2)",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);

    if !has_v2 {
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS whiteboards (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                scene_json TEXT NOT NULL,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                local_revision INTEGER NOT NULL DEFAULT 1,
                cloud_revision INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_whiteboards_updated ON whiteboards(updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_whiteboards_deleted ON whiteboards(deleted_at);
            ",
        )
        .map_err(|e| e.to_string())?;

        conn.execute(
            "INSERT INTO migrations (version, name, applied_at) VALUES (2, '002_whiteboards', ?)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
    }

    let has_v3: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM migrations WHERE version = 3)",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);

    if !has_v3 {
        conn.execute_batch(
            "
            ALTER TABLE notes ADD COLUMN is_encrypted INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE whiteboards ADD COLUMN is_encrypted INTEGER NOT NULL DEFAULT 0;
            CREATE TABLE IF NOT EXISTS vault_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                password_salt TEXT NOT NULL,
                wrapped_dek TEXT NOT NULL,
                kdf_algo TEXT NOT NULL DEFAULT 'scrypt-v1',
                updated_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())?;

        conn.execute(
            "INSERT INTO migrations (version, name, applied_at) VALUES (3, '003_encryption', ?)",
            params![Utc::now().to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
    }

    seed_welcome_note(&conn)?;
    Ok(conn)
}

fn seed_welcome_note(conn: &Connection) -> Result<(), String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
        .unwrap_or(0);
    if count > 0 {
        return Ok(());
    }

    let now = Utc::now().to_rfc3339();
    let folder_id = Uuid::new_v4().to_string();
    let note_id = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, local_revision, cloud_revision) VALUES (?, 'Getting Started', NULL, 0, ?, ?, 1, 0)",
        params![folder_id, now, now],
    )
    .map_err(|e| e.to_string())?;

    let welcome_doc = serde_json::json!({
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    { "type": "text", "text": "Welcome to " },
                    { "type": "text", "marks": [{ "type": "bold" }], "text": "Notes" },
                    { "type": "text", "text": " — a fast, local-first desktop workspace inspired by Apple Notes and macOS." }
                ]
            }
        ]
    })
    .to_string();

    conn.execute(
        "INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, local_revision, cloud_revision) VALUES (?, 'Welcome to Notes', ?, 'Welcome to Notes — a fast, local-first desktop workspace inspired by Apple Notes and macOS.', ?, 1, 0, 0, 0, ?, ?, 1, 0)",
        params![note_id, welcome_doc, folder_id, now, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}
