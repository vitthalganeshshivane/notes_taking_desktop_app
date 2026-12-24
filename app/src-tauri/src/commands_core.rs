use crate::crypto::{aes_gcm_decrypt, aes_gcm_encrypt, derive_key};
use crate::state::AppState;
use crate::sync::enqueue_sync;
use base64::Engine;
use chrono::Utc;
use rand::RngCore;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;
use tauri::State;
use uuid::Uuid;

fn get_note_tags(conn: &Connection, note_id: &str) -> Vec<Value> {
    let mut stmt = match conn.prepare(
        "SELECT t.id, t.name, t.color FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ? AND t.deleted_at IS NULL",
    ) {
        Ok(s) => s,
        Err(_) => return vec![],
    };
    let rows = stmt
        .query_map(params![note_id], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "name": r.get::<_, String>(1)?,
                "color": r.get::<_, String>(2)?
            }))
        })
        .ok();
    match rows {
        Some(iter) => iter.filter_map(|x| x.ok()).collect(),
        None => vec![],
    }
}

pub fn row_to_note(conn: &Connection, r: &rusqlite::Row) -> rusqlite::Result<Value> {
    let id: String = r.get("id")?;
    let tags = get_note_tags(conn, &id);
    Ok(json!({
        "id": id,
        "title": r.get::<_, String>("title")?,
        "content_json": r.get::<_, String>("content_json")?,
        "content_text": r.get::<_, String>("content_text")?,
        "folder_id": r.get::<_, Option<String>>("folder_id")?,
        "is_pinned": r.get::<_, i64>("is_pinned")? != 0,
        "is_favorite": r.get::<_, i64>("is_favorite")? != 0,
        "is_archived": r.get::<_, i64>("is_archived")? != 0,
        "is_encrypted": r.get::<_, i64>("is_encrypted")? != 0,
        "is_conflict_copy": r.get::<_, i64>("is_conflict_copy")? != 0,
        "conflict_of_id": r.get::<_, Option<String>>("conflict_of_id")?,
        "created_at": r.get::<_, String>("created_at")?,
        "updated_at": r.get::<_, String>("updated_at")?,
        "deleted_at": r.get::<_, Option<String>>("deleted_at")?,
        "local_revision": r.get::<_, i64>("local_revision")?,
        "cloud_revision": r.get::<_, i64>("cloud_revision")?,
        "tags": tags
    }))
}

pub fn fetch_note_by_id(conn: &Connection, id: &str) -> Option<Value> {
    conn.query_row("SELECT * FROM notes WHERE id = ?", params![id], |r| row_to_note(conn, r))
        .ok()
}

pub fn fetch_whiteboard_by_id(conn: &Connection, id: &str) -> Option<Value> {
    conn.query_row("SELECT * FROM whiteboards WHERE id = ?", params![id], |r| {
        Ok(json!({
            "id": r.get::<_, String>("id")?,
            "title": r.get::<_, String>("title")?,
            "scene_json": r.get::<_, String>("scene_json")?,
            "is_pinned": r.get::<_, i64>("is_pinned")? != 0,
            "is_favorite": r.get::<_, i64>("is_favorite")? != 0,
            "is_encrypted": r.get::<_, i64>("is_encrypted")? != 0,
            "created_at": r.get::<_, String>("created_at")?,
            "updated_at": r.get::<_, String>("updated_at")?,
            "deleted_at": r.get::<_, Option<String>>("deleted_at")?,
            "local_revision": r.get::<_, i64>("local_revision")?,
            "cloud_revision": r.get::<_, i64>("cloud_revision")?
        }))
    })
    .ok()
}

#[tauri::command]
pub fn window_get_platform() -> String {
    if cfg!(target_os = "macos") {
        "darwin".into()
    } else if cfg!(target_os = "linux") {
        "linux".into()
    } else {
        "win32".into()
    }
}

#[tauri::command]
pub fn notes_list(state: State<AppState>, filter: Option<Value>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let f = filter.unwrap_or_else(|| json!({}));
    let collection = f.get("collection").and_then(|v| v.as_str()).unwrap_or("all");
    let folder_id = f.get("folderId").and_then(|v| v.as_str());
    let tag_id = f.get("tagId").and_then(|v| v.as_str());
    let search = f.get("search").and_then(|v| v.as_str()).unwrap_or("").trim();
    let sort_by = match f.get("sortBy").and_then(|v| v.as_str()).unwrap_or("updated_at") {
        "created_at" => "created_at",
        "title" => "title",
        _ => "updated_at",
    };
    let sort_order = if f.get("sortOrder").and_then(|v| v.as_str()) == Some("asc") {
        "ASC"
    } else {
        "DESC"
    };

    let mut conds: Vec<String> = Vec::new();
    let mut bind_vals: Vec<String> = Vec::new();

    if collection == "trash" {
        conds.push("deleted_at IS NOT NULL".into());
    } else {
        conds.push("deleted_at IS NULL".into());
        if collection == "archived" {
            conds.push("is_archived = 1".into());
        } else {
            conds.push("is_archived = 0".into());
            if collection == "favorites" {
                conds.push("is_favorite = 1".into());
            } else if collection == "pinned" {
                conds.push("is_pinned = 1".into());
            } else if collection == "folder" {
                if let Some(fid) = folder_id {
                    conds.push("folder_id = ?".into());
                    bind_vals.push(fid.to_string());
                } else {
                    conds.push("folder_id IS NULL".into());
                }
            } else if collection == "tag" {
                if let Some(tid) = tag_id {
                    conds.push("EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = notes.id AND nt.tag_id = ?)".into());
                    bind_vals.push(tid.to_string());
                }
            } else if collection == "recent" {
                let cutoff = (Utc::now() - chrono::Duration::days(14)).to_rfc3339();
                conds.push("updated_at >= ?".into());
                bind_vals.push(cutoff);
            }
        }
    }

    if !search.is_empty() {
        conds.push("(title LIKE ? OR content_text LIKE ?)".into());
        let pat = format!("%{search}%");
        bind_vals.push(pat.clone());
        bind_vals.push(pat);
    }

    let sql = format!(
        "SELECT * FROM notes WHERE {} ORDER BY is_pinned DESC, {} {}",
        conds.join(" AND "),
        sort_by,
        sort_order
    );

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let params_refs: Vec<&dyn rusqlite::ToSql> = bind_vals.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let notes: Vec<Value> = stmt
        .query_map(params_refs.as_slice(), |r| row_to_note(&conn, r))
        .map_err(|e| e.to_string())?
        .filter_map(|x| x.ok())
        .collect();

    let counts = conn
        .query_row(
            "SELECT
              COALESCE(SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 AND is_favorite = 1 THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 AND is_pinned = 1 THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN deleted_at IS NULL AND is_archived = 1 THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0)
            FROM notes",
            [],
            |r| {
                Ok(json!({
                    "all": r.get::<_, i64>(0)?,
                    "favorites": r.get::<_, i64>(1)?,
                    "pinned": r.get::<_, i64>(2)?,
                    "archived": r.get::<_, i64>(3)?,
                    "trash": r.get::<_, i64>(4)?
                }))
            },
        )
        .unwrap_or_else(|_| json!({ "all": 0, "favorites": 0, "pinned": 0, "archived": 0, "trash": 0 }));

    Ok(json!({ "notes": notes, "counts": counts }))
}

#[tauri::command]
pub fn notes_get(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut note = match fetch_note_by_id(&conn, &id) {
        Some(n) => n,
        None => return Ok(Value::Null),
    };
    if note["is_encrypted"].as_bool().unwrap_or(false) {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        if let Some(key) = dek.as_ref() {
            let ct = note["content_json"].as_str().unwrap_or("");
            let plain = aes_gcm_decrypt(key, ct)?;
            note["content_json"] = Value::String(plain);
            note["locked"] = Value::Bool(false);
        } else {
            note["content_json"] = Value::String("{}".into());
            note["content_text"] = Value::String(String::new());
            note["locked"] = Value::Bool(true);
        }
    }
    Ok(note)
}

#[tauri::command]
pub fn notes_create(state: State<AppState>, payload: Option<Value>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let p = payload.unwrap_or_else(|| json!({}));
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let title = p.get("title").and_then(|v| v.as_str()).unwrap_or("");
    let content_json = p
        .get("contentJson")
        .and_then(|v| v.as_str())
        .unwrap_or(r#"{"type":"doc","content":[{"type":"paragraph"}]}"#);
    let content_text = p.get("contentText").and_then(|v| v.as_str()).unwrap_or("");
    let folder_id = p.get("folderId").and_then(|v| v.as_str());
    let is_pinned = if p.get("isPinned").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
    let is_fav = if p.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };

    conn.execute(
        "INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 1, 0)",
        params![id, title, content_json, content_text, folder_id, is_pinned, is_fav, now, now],
    )
    .map_err(|e| e.to_string())?;

    let created = fetch_note_by_id(&conn, &id).ok_or("Failed to fetch created note")?;
    enqueue_sync(&conn, "note", &id, "upsert", &created);
    Ok(created)
}

#[tauri::command]
pub fn notes_update(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Missing note id")?;
    let existing = fetch_note_by_id(&conn, id).ok_or("Note not found")?;
    let is_enc = existing["is_encrypted"].as_bool().unwrap_or(false);

    let title = payload.get("title").and_then(|v| v.as_str()).unwrap_or_else(|| existing["title"].as_str().unwrap_or(""));
    let mut content_json = payload
        .get("contentJson")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| existing["content_json"].as_str().unwrap_or("").to_string());
    let mut content_text = payload
        .get("contentText")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| existing["content_text"].as_str().unwrap_or("").to_string());

    if is_enc && payload.get("contentJson").is_some() {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        let key = dek.as_ref().ok_or("Vault is locked")?;
        content_json = aes_gcm_encrypt(key, &content_json)?;
        content_text = "[Encrypted Note]".into();
    }

    let folder_id: Option<String> = if payload.get("folderId").is_some() {
        payload.get("folderId").and_then(|v| v.as_str()).map(String::from)
    } else {
        existing["folder_id"].as_str().map(String::from)
    };
    let is_pinned = if payload.get("isPinned").and_then(|v| v.as_bool()).unwrap_or_else(|| existing["is_pinned"].as_bool().unwrap_or(false)) { 1 } else { 0 };
    let is_fav = if payload.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or_else(|| existing["is_favorite"].as_bool().unwrap_or(false)) { 1 } else { 0 };
    let is_arch = if payload.get("isArchived").and_then(|v| v.as_bool()).unwrap_or_else(|| existing["is_archived"].as_bool().unwrap_or(false)) { 1 } else { 0 };
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE notes SET title = ?, content_json = ?, content_text = ?, folder_id = ?, is_pinned = ?, is_favorite = ?, is_archived = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?",
        params![title, content_json, content_text, folder_id, is_pinned, is_fav, is_arch, now, id],
    )
    .map_err(|e| e.to_string())?;

    let mut updated = fetch_note_by_id(&conn, id).ok_or("Note not found after update")?;
    enqueue_sync(&conn, "note", id, "upsert", &updated);

    if is_enc {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        if let Some(key) = dek.as_ref() {
            let ct = updated["content_json"].as_str().unwrap_or("");
            if let Ok(plain) = aes_gcm_decrypt(key, ct) {
                updated["content_json"] = Value::String(plain);
                updated["locked"] = Value::Bool(false);
            }
        }
    }
    Ok(updated)
}

#[tauri::command]
pub fn notes_soft_delete(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE notes SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?",
        params![now, now, id],
    )
    .map_err(|e| e.to_string())?;
    let updated = fetch_note_by_id(&conn, &id).unwrap_or(Value::Null);
    if !updated.is_null() {
        enqueue_sync(&conn, "note", &id, "upsert", &updated);
    }
    Ok(updated)
}

#[tauri::command]
pub fn notes_restore(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE notes SET deleted_at = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?",
        params![now, id],
    )
    .map_err(|e| e.to_string())?;
    let updated = fetch_note_by_id(&conn, &id).unwrap_or(Value::Null);
    if !updated.is_null() {
        enqueue_sync(&conn, "note", &id, "upsert", &updated);
    }
    Ok(updated)
}

#[tauri::command]
pub fn notes_permanent_delete(state: State<AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let existing = match fetch_note_by_id(&conn, &id) {
        Some(n) => n,
        None => return Ok(false),
    };
    let now = Utc::now().to_rfc3339();
    conn.execute("DELETE FROM notes WHERE id = ?", params![id]).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO tombstones (entity_type, entity_id, deleted_at, synced) VALUES ('note', ?, ?, 0)",
        params![id, now],
    )
    .map_err(|e| e.to_string())?;
    enqueue_sync(
        &conn,
        "note",
        &id,
        "delete",
        &json!({ "id": id, "deletedAt": now, "cloudRevision": existing["cloud_revision"] }),
    );
    Ok(true)
}

#[tauri::command]
pub fn notes_empty_trash(state: State<AppState>) -> Result<usize, String> {
    let ids: Vec<String> = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn.prepare("SELECT id FROM notes WHERE deleted_at IS NOT NULL").map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.filter_map(|x| x.ok()).collect()
    };
    let count = ids.len();
    for id in ids {
        let _ = notes_permanent_delete(state.clone(), id)?;
    }
    Ok(count)
}

// Whiteboards
#[tauri::command]
pub fn whiteboards_list(state: State<AppState>, filter: Option<Value>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let f = filter.unwrap_or_else(|| json!({}));
    let search = f.get("search").and_then(|v| v.as_str()).unwrap_or("").trim();
    let include_deleted = f.get("includeDeleted").and_then(|v| v.as_bool()).unwrap_or(false);

    let del_clause = if include_deleted { "deleted_at IS NOT NULL" } else { "deleted_at IS NULL" };
    let sql = if search.is_empty() {
        format!("SELECT id, title, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision FROM whiteboards WHERE {del_clause} ORDER BY is_pinned DESC, updated_at DESC")
    } else {
        format!("SELECT id, title, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision FROM whiteboards WHERE {del_clause} AND title LIKE ? ORDER BY is_pinned DESC, updated_at DESC")
    };

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mapper = |r: &rusqlite::Row| {
        Ok(json!({
            "id": r.get::<_, String>(0)?,
            "title": r.get::<_, String>(1)?,
            "is_pinned": r.get::<_, i64>(2)? != 0,
            "is_favorite": r.get::<_, i64>(3)? != 0,
            "is_encrypted": r.get::<_, i64>(4)? != 0,
            "created_at": r.get::<_, String>(5)?,
            "updated_at": r.get::<_, String>(6)?,
            "deleted_at": r.get::<_, Option<String>>(7)?,
            "local_revision": r.get::<_, i64>(8)?,
            "cloud_revision": r.get::<_, i64>(9)?
        }))
    };

    let items: Vec<Value> = if search.is_empty() {
        stmt.query_map([], mapper).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).collect()
    } else {
        let pat = format!("%{search}%");
        stmt.query_map(params![pat], mapper).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).collect()
    };
    Ok(items)
}

#[tauri::command]
pub fn whiteboards_get(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut wb = match fetch_whiteboard_by_id(&conn, &id) {
        Some(w) => w,
        None => return Ok(Value::Null),
    };
    if wb["is_encrypted"].as_bool().unwrap_or(false) {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        if let Some(key) = dek.as_ref() {
            let ct = wb["scene_json"].as_str().unwrap_or("");
            wb["scene_json"] = Value::String(aes_gcm_decrypt(key, ct)?);
            wb["locked"] = Value::Bool(false);
        } else {
            wb["scene_json"] = Value::String("{}".into());
            wb["locked"] = Value::Bool(true);
        }
    }
    Ok(wb)
}

#[tauri::command]
pub fn whiteboards_create(state: State<AppState>, payload: Option<Value>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let p = payload.unwrap_or_else(|| json!({}));
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let title = p.get("title").and_then(|v| v.as_str()).unwrap_or("Untitled Whiteboard");
    let scene_json = p
        .get("sceneJson")
        .and_then(|v| v.as_str())
        .unwrap_or(r##"{"elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}"##);
    conn.execute(
        "INSERT INTO whiteboards (id, title, scene_json, is_pinned, is_favorite, is_encrypted, created_at, updated_at, local_revision, cloud_revision) VALUES (?, ?, ?, 0, 0, 0, ?, ?, 1, 0)",
        params![id, title, scene_json, now, now],
    )
    .map_err(|e| e.to_string())?;
    let created = fetch_whiteboard_by_id(&conn, &id).ok_or("Failed to fetch whiteboard")?;
    enqueue_sync(&conn, "whiteboard", &id, "upsert", &created);
    Ok(created)
}

#[tauri::command]
pub fn whiteboards_update(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Missing whiteboard id")?;
    let existing = fetch_whiteboard_by_id(&conn, id).ok_or("Whiteboard not found")?;
    let is_enc = existing["is_encrypted"].as_bool().unwrap_or(false);

    let title = payload.get("title").and_then(|v| v.as_str()).unwrap_or_else(|| existing["title"].as_str().unwrap_or(""));
    let mut scene_json = payload
        .get("sceneJson")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| existing["scene_json"].as_str().unwrap_or("{}").to_string());

    if is_enc && payload.get("sceneJson").is_some() {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        let key = dek.as_ref().ok_or("Vault is locked")?;
        scene_json = aes_gcm_encrypt(key, &scene_json)?;
    }

    let is_pinned = if payload.get("isPinned").and_then(|v| v.as_bool()).unwrap_or_else(|| existing["is_pinned"].as_bool().unwrap_or(false)) { 1 } else { 0 };
    let is_fav = if payload.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or_else(|| existing["is_favorite"].as_bool().unwrap_or(false)) { 1 } else { 0 };
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE whiteboards SET title = ?, scene_json = ?, is_pinned = ?, is_favorite = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?",
        params![title, scene_json, is_pinned, is_fav, now, id],
    )
    .map_err(|e| e.to_string())?;

    let mut updated = fetch_whiteboard_by_id(&conn, id).ok_or("Whiteboard not found")?;
    enqueue_sync(&conn, "whiteboard", id, "upsert", &updated);
    if is_enc {
        let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
        if let Some(key) = dek.as_ref() {
            if let Ok(plain) = aes_gcm_decrypt(key, updated["scene_json"].as_str().unwrap_or("")) {
                updated["scene_json"] = Value::String(plain);
                updated["locked"] = Value::Bool(false);
            }
        }
    }
    Ok(updated)
}

#[tauri::command]
pub fn whiteboards_soft_delete(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute("UPDATE whiteboards SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, now, id]).map_err(|e| e.to_string())?;
    let updated = fetch_whiteboard_by_id(&conn, &id).unwrap_or(Value::Null);
    if !updated.is_null() {
        enqueue_sync(&conn, "whiteboard", &id, "upsert", &updated);
    }
    Ok(updated)
}

#[tauri::command]
pub fn whiteboards_restore(state: State<AppState>, id: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute("UPDATE whiteboards SET deleted_at = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, id]).map_err(|e| e.to_string())?;
    let updated = fetch_whiteboard_by_id(&conn, &id).unwrap_or(Value::Null);
    if !updated.is_null() {
        enqueue_sync(&conn, "whiteboard", &id, "upsert", &updated);
    }
    Ok(updated)
}

#[tauri::command]
pub fn whiteboards_permanent_delete(state: State<AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let existing = match fetch_whiteboard_by_id(&conn, &id) {
        Some(w) => w,
        None => return Ok(false),
    };
    let now = Utc::now().to_rfc3339();
    conn.execute("DELETE FROM whiteboards WHERE id = ?", params![id]).map_err(|e| e.to_string())?;
    conn.execute("INSERT INTO tombstones (entity_type, entity_id, deleted_at, synced) VALUES ('whiteboard', ?, ?, 0)", params![id, now]).map_err(|e| e.to_string())?;
    enqueue_sync(&conn, "whiteboard", &id, "delete", &json!({ "id": id, "deletedAt": now, "cloudRevision": existing["cloud_revision"] }));
    Ok(true)
}

// Folders
#[tauri::command]
pub fn folders_list(state: State<AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT f.id, f.name, f.parent_id, f.sort_order, f.created_at, f.updated_at, (SELECT COUNT(*) FROM notes n WHERE n.folder_id = f.id AND n.deleted_at IS NULL AND n.is_archived = 0) AS note_count FROM folders f WHERE f.deleted_at IS NULL ORDER BY f.sort_order ASC, f.name ASC").map_err(|e| e.to_string())?;
    let list = stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "name": r.get::<_, String>(1)?,
                "parent_id": r.get::<_, Option<String>>(2)?,
                "sort_order": r.get::<_, i64>(3)?,
                "created_at": r.get::<_, String>(4)?,
                "updated_at": r.get::<_, String>(5)?,
                "note_count": r.get::<_, i64>(6)?
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|x| x.ok())
        .collect();
    Ok(list)
}

#[tauri::command]
pub fn folders_create(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("New Folder").trim();
    let parent_id = payload.get("parentId").and_then(|v| v.as_str());
    let now = Utc::now().to_rfc3339();
    conn.execute("INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, local_revision, cloud_revision) VALUES (?, ?, ?, 0, ?, ?, 1, 0)", params![id, name, parent_id, now, now]).map_err(|e| e.to_string())?;
    let created = json!({ "id": id, "name": name, "parent_id": parent_id, "sort_order": 0, "created_at": now, "updated_at": now, "local_revision": 1, "cloud_revision": 0 });
    enqueue_sync(&conn, "folder", &id, "upsert", &created);
    Ok(created)
}

#[tauri::command]
pub fn folders_rename(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Missing id")?;
    let name = payload.get("name").and_then(|v| v.as_str()).ok_or("Missing name")?.trim();
    let now = Utc::now().to_rfc3339();
    conn.execute("UPDATE folders SET name = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![name, now, id]).map_err(|e| e.to_string())?;
    let updated = conn.query_row("SELECT id, name, parent_id, sort_order, created_at, updated_at, local_revision, cloud_revision FROM folders WHERE id = ?", params![id], |r| {
        Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "parent_id": r.get::<_, Option<String>>(2)?, "sort_order": r.get::<_, i64>(3)?, "created_at": r.get::<_, String>(4)?, "updated_at": r.get::<_, String>(5)?, "local_revision": r.get::<_, i64>(6)?, "cloud_revision": r.get::<_, i64>(7)? }))
    }).map_err(|e| e.to_string())?;
    enqueue_sync(&conn, "folder", id, "upsert", &updated);
    Ok(updated)
}

#[tauri::command]
pub fn folders_move(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Missing id")?;
    let parent_id = payload.get("parentId").and_then(|v| v.as_str());
    let now = Utc::now().to_rfc3339();
    conn.execute("UPDATE folders SET parent_id = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![parent_id, now, id]).map_err(|e| e.to_string())?;
    Ok(json!({ "id": id, "parent_id": parent_id }))
}

#[tauri::command]
pub fn folders_delete(state: State<AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    let cloud_rev: i64 = conn.query_row("SELECT cloud_revision FROM folders WHERE id = ?", params![id], |r| r.get(0)).unwrap_or(0);
    conn.execute("UPDATE notes SET folder_id = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE folder_id = ?", params![now, id]).map_err(|e| e.to_string())?;
    conn.execute("UPDATE folders SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, now, id]).map_err(|e| e.to_string())?;
    enqueue_sync(&conn, "folder", &id, "delete", &json!({ "id": id, "deletedAt": now, "cloudRevision": cloud_rev }));
    Ok(true)
}

// Tags
#[tauri::command]
pub fn tags_list(state: State<AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT t.id, t.name, t.color, (SELECT COUNT(*) FROM note_tags nt JOIN notes n ON n.id = nt.note_id WHERE nt.tag_id = t.id AND n.deleted_at IS NULL) AS note_count FROM tags t WHERE t.deleted_at IS NULL ORDER BY t.name ASC").map_err(|e| e.to_string())?;
    let list = stmt.query_map([], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "color": r.get::<_, String>(2)?, "note_count": r.get::<_, i64>(3)? }))).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).collect();
    Ok(list)
}

#[tauri::command]
pub fn tags_create(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
    let color = payload.get("color").and_then(|v| v.as_str()).unwrap_or("#007AFF");
    let now = Utc::now().to_rfc3339();
    if let Ok(existing) = conn.query_row("SELECT id, name, color FROM tags WHERE LOWER(name) = LOWER(?)", params![name], |r| Ok(json!({ "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "color": r.get::<_, String>(2)? }))) {
        let _ = conn.execute("UPDATE tags SET deleted_at = NULL, updated_at = ? WHERE id = ?", params![now, existing["id"].as_str().unwrap_or("")]);
        return Ok(existing);
    }
    let id = Uuid::new_v4().to_string();
    conn.execute("INSERT INTO tags (id, name, color, created_at, updated_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, 1, 0)", params![id, name, color, now, now]).map_err(|e| e.to_string())?;
    Ok(json!({ "id": id, "name": name, "color": color }))
}

#[tauri::command]
pub fn tags_delete(state: State<AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    conn.execute("UPDATE tags SET deleted_at = ?, updated_at = ? WHERE id = ?", params![now, now, id]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM note_tags WHERE tag_id = ?", params![id]).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn tags_set_for_note(state: State<AppState>, payload: Value) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let note_id = payload.get("noteId").and_then(|v| v.as_str()).ok_or("Missing noteId")?;
    let tag_ids = payload.get("tagIds").and_then(|v| v.as_array()).ok_or("Missing tagIds")?;
    let now = Utc::now().to_rfc3339();
    conn.execute("DELETE FROM note_tags WHERE note_id = ?", params![note_id]).map_err(|e| e.to_string())?;
    for t in tag_ids {
        if let Some(tid) = t.as_str() {
            let _ = conn.execute("INSERT OR IGNORE INTO note_tags (note_id, tag_id, created_at) VALUES (?, ?, ?)", params![note_id, tid, now]);
        }
    }
    let _ = conn.execute("UPDATE notes SET updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, note_id]);
    Ok(get_note_tags(&conn, note_id))
}

// Preferences
pub fn get_all_prefs_inner(conn: &Connection) -> Value {
    let mut prefs = json!({
        "designLanguage": "liquid-glass",
        "appearance": "system",
        "sidebarWidth": 224,
        "notesListWidth": 276,
        "sidebarCollapsed": false,
        "notesListCollapsed": false,
        "editorWidth": "comfortable",
        "fontSize": 15,
        "autoBackupEnabled": true,
        "launchAtStartup": false,
        "minimizeToTray": true,
        "syncServerUrl": "https://notestakingdesktopapp.vercel.app",
        "autoSyncEnabled": true,
        "autoSyncIntervalMinutes": 1
    });
    if let Ok(mut stmt) = conn.prepare("SELECT key, value_json FROM preferences") {
        if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
            for row in rows.flatten() {
                if let Ok(val) = serde_json::from_str::<Value>(&row.1) {
                    if let Some(obj) = prefs.as_object_mut() {
                        obj.insert(row.0, val);
                    }
                }
            }
        }
    }
    prefs
}

#[tauri::command]
pub fn preferences_get_all(state: State<AppState>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    Ok(get_all_prefs_inner(&conn))
}

#[tauri::command]
pub fn preferences_set(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let key = payload.get("key").and_then(|v| v.as_str()).ok_or("Missing key")?;
    let val = payload.get("value").ok_or("Missing value")?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO preferences (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
        params![key, val.to_string(), now],
    )
    .map_err(|e| e.to_string())?;
    Ok(get_all_prefs_inner(&conn))
}

// Backups
#[tauri::command]
pub fn backups_list(state: State<AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, filename, file_path, type, size_bytes, note_count, sha256, created_at FROM backups ORDER BY created_at DESC").map_err(|e| e.to_string())?;
    let list = stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "filename": r.get::<_, String>(1)?,
                "file_path": r.get::<_, String>(2)?,
                "type": r.get::<_, String>(3)?,
                "size_bytes": r.get::<_, i64>(4)?,
                "note_count": r.get::<_, i64>(5)?,
                "sha256": r.get::<_, String>(6)?,
                "created_at": r.get::<_, String>(7)?
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|x| x.ok())
        .collect();
    Ok(list)
}

#[tauri::command]
pub fn backups_create(state: State<AppState>, backup_type: Option<String>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let btype = backup_type.unwrap_or_else(|| "manual".into());
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let stamp = now.replace([':', '.'], "-");
    let filename = format!("notes-backup-{btype}-{stamp}.json");
    let file_path = state.backup_dir.join(&filename);

    let notes_vec: Vec<Value> = {
        let mut s = conn.prepare("SELECT * FROM notes").map_err(|e| e.to_string())?;
        let r = s.query_map([], |row| row_to_note(&conn, row)).map_err(|e| e.to_string())?;
        r.filter_map(|x| x.ok()).collect()
    };
    let note_count = notes_vec.iter().filter(|n| n["deleted_at"].is_null()).count() as i64;
    let snapshot = json!({ "formatVersion": 1, "createdAt": now, "type": btype, "notes": notes_vec });
    let json_str = serde_json::to_string_pretty(&snapshot).map_err(|e| e.to_string())?;
    fs::write(&file_path, &json_str).map_err(|e| e.to_string())?;
    let size_bytes = json_str.len() as i64;
    let sha256 = hex::encode(Sha256::digest(json_str.as_bytes()));

    conn.execute(
        "INSERT INTO backups (id, filename, file_path, type, size_bytes, note_count, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![id, filename, file_path.to_string_lossy().to_string(), btype, size_bytes, note_count, sha256, now],
    )
    .map_err(|e| e.to_string())?;

    Ok(json!({ "id": id, "filename": filename, "type": btype, "size_bytes": size_bytes, "note_count": note_count, "sha256": sha256, "created_at": now }))
}

#[tauri::command]
pub fn backups_restore(state: State<AppState>, id: String) -> Result<Value, String> {
    let file_path: String = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT file_path FROM backups WHERE id = ?", params![id], |r| r.get(0))
            .map_err(|_| "Backup not found".to_string())?
    };
    let safety = backups_create(state.clone(), Some("pre-restore".into()))?;
    let raw = fs::read_to_string(Path::new(&file_path)).map_err(|e| e.to_string())?;
    let parsed: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let notes = parsed["notes"].as_array().ok_or("Invalid backup snapshot")?;

    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM notes", []).map_err(|e| e.to_string())?;
    for n in notes {
        let _ = conn.execute(
            "INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                n["id"].as_str().unwrap_or(""),
                n["title"].as_str().unwrap_or(""),
                n["content_json"].as_str().unwrap_or("{}"),
                n["content_text"].as_str().unwrap_or(""),
                n["folder_id"].as_str(),
                if n["is_pinned"].as_bool().unwrap_or(false) { 1 } else { 0 },
                if n["is_favorite"].as_bool().unwrap_or(false) { 1 } else { 0 },
                if n["is_archived"].as_bool().unwrap_or(false) { 1 } else { 0 },
                if n["is_encrypted"].as_bool().unwrap_or(false) { 1 } else { 0 },
                n["created_at"].as_str().unwrap_or(""),
                n["updated_at"].as_str().unwrap_or(""),
                n["deleted_at"].as_str(),
                n["local_revision"].as_i64().unwrap_or(1),
                n["cloud_revision"].as_i64().unwrap_or(0)
            ],
        );
    }
    Ok(json!({ "restored": true, "safetyBackupId": safety["id"], "noteCount": notes.len() }))
}

// Vault commands
#[tauri::command]
pub fn vault_get_status(state: State<AppState>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let configured: bool = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM vault_config WHERE id = 1)", [], |r| r.get(0))
        .unwrap_or(false);
    let unlocked = state.unlocked_dek.lock().map_err(|e| e.to_string())?.is_some();
    Ok(json!({ "configured": configured, "unlocked": unlocked }))
}

#[tauri::command]
pub fn vault_unlock(state: State<AppState>, password: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let (salt, wrapped): (String, String) = conn
        .query_row("SELECT password_salt, wrapped_dek FROM vault_config WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|_| "Encryption vault is not configured".to_string())?;
    let kek = derive_key(&password, &salt)?;
    let dek_hex = aes_gcm_decrypt(&kek, &wrapped)?;
    let dek_bytes = hex::decode(&dek_hex).map_err(|e| e.to_string())?;
    if dek_bytes.len() != 32 {
        return Err("Invalid DEK length".into());
    }
    let mut arr = [0u8; 32];
    arr.copy_from_slice(&dek_bytes);
    *state.unlocked_dek.lock().map_err(|e| e.to_string())? = Some(arr);
    Ok(json!({ "configured": true, "unlocked": true }))
}

#[tauri::command]
pub fn vault_lock(state: State<AppState>) -> Result<Value, String> {
    *state.unlocked_dek.lock().map_err(|e| e.to_string())? = None;
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let configured: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM vault_config WHERE id = 1)", [], |r| r.get(0)).unwrap_or(false);
    Ok(json!({ "configured": configured, "unlocked": false }))
}

#[tauri::command]
pub fn vault_toggle_item_lock(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let dek = state.unlocked_dek.lock().map_err(|e| e.to_string())?;
    let key = dek.as_ref().ok_or("Unlock your vault first")?;
    let item_type = payload.get("type").and_then(|v| v.as_str()).ok_or("Missing type")?;
    let id = payload.get("id").and_then(|v| v.as_str()).ok_or("Missing id")?;
    let encrypt = payload.get("encrypt").and_then(|v| v.as_bool()).unwrap_or(true);

    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    if item_type == "note" {
        let note = fetch_note_by_id(&conn, id).ok_or("Note not found")?;
        let currently_enc = note["is_encrypted"].as_bool().unwrap_or(false);
        if encrypt && !currently_enc {
            let ct = aes_gcm_encrypt(key, note["content_json"].as_str().unwrap_or("{}"))?;
            conn.execute("UPDATE notes SET content_json = ?, content_text = '[Encrypted Note]', is_encrypted = 1, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![ct, now, id]).map_err(|e| e.to_string())?;
        } else if !encrypt && currently_enc {
            let plain = aes_gcm_decrypt(key, note["content_json"].as_str().unwrap_or(""))?;
            conn.execute("UPDATE notes SET content_json = ?, content_text = '', is_encrypted = 0, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![plain, now, id]).map_err(|e| e.to_string())?;
        }
        let updated = fetch_note_by_id(&conn, id).ok_or("Note not found")?;
        enqueue_sync(&conn, "note", id, "upsert", &updated);
        return Ok(updated);
    } else if item_type == "whiteboard" {
        let wb = fetch_whiteboard_by_id(&conn, id).ok_or("Whiteboard not found")?;
        let currently_enc = wb["is_encrypted"].as_bool().unwrap_or(false);
        if encrypt && !currently_enc {
            let ct = aes_gcm_encrypt(key, wb["scene_json"].as_str().unwrap_or("{}"))?;
            conn.execute("UPDATE whiteboards SET scene_json = ?, is_encrypted = 1, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![ct, now, id]).map_err(|e| e.to_string())?;
        } else if !encrypt && currently_enc {
            let plain = aes_gcm_decrypt(key, wb["scene_json"].as_str().unwrap_or(""))?;
            conn.execute("UPDATE whiteboards SET scene_json = ?, is_encrypted = 0, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![plain, now, id]).map_err(|e| e.to_string())?;
        }
        let updated = fetch_whiteboard_by_id(&conn, id).ok_or("Whiteboard not found")?;
        enqueue_sync(&conn, "whiteboard", id, "upsert", &updated);
        return Ok(updated);
    }
    Err("Invalid item type".into())
}

#[tauri::command]
pub fn attachments_save_image(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let note_id = payload.get("noteId").and_then(|v| v.as_str()).ok_or("Missing noteId")?;
    let file_path = payload.get("filePath").and_then(|v| v.as_str()).ok_or("Missing filePath")?;
    let bytes = fs::read(file_path).map_err(|e| e.to_string())?;
    if bytes.len() > 10 * 1024 * 1024 {
        return Err("Image exceeds 10MB limit".into());
    }
    let ext = Path::new(file_path).extension().and_then(|e| e.to_str()).unwrap_or("png").to_lowercase();
    let mime = if ext == "jpg" || ext == "jpeg" { "image/jpeg".to_string() } else { format!("image/{ext}") };
    let id = Uuid::new_v4().to_string();
    let dest = state.attachments_dir.join(format!("{id}.{ext}"));
    fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    let sha = hex::encode(Sha256::digest(&bytes));
    let now = Utc::now().to_rfc3339();
    let orig_name = Path::new(file_path).file_name().and_then(|n| n.to_str()).unwrap_or("image.png");

    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO attachments (id, note_id, filename, mime_type, size_bytes, local_path, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![id, note_id, orig_name, mime, bytes.len() as i64, dest.to_string_lossy().to_string(), sha, now],
    )
    .map_err(|e| e.to_string())?;

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(json!({ "canceled": false, "id": id, "filename": orig_name, "src": format!("data:{mime};base64,{b64}"), "sizeBytes": bytes.len() }))
}

pub fn setup_vault_local(state: &AppState, password: &str) -> Result<(String, String, String), String> {
    if password.len() < 6 {
        return Err("Encryption password must be at least 6 characters".into());
    }
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM vault_config WHERE id = 1)", [], |r| r.get(0)).unwrap_or(false);
    if exists {
        return Err("Encryption vault is already configured".into());
    }
    let mut dek = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut dek);
    let dek_hex = hex::encode(dek);
    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let salt_hex = hex::encode(salt);
    let kek = derive_key(password, &salt_hex)?;
    let wrapped = aes_gcm_encrypt(&kek, &dek_hex)?;
    let now = Utc::now().to_rfc3339();
    conn.execute("INSERT INTO vault_config (id, password_salt, wrapped_dek, kdf_algo, updated_at) VALUES (1, ?, ?, 'scrypt-v1', ?)", params![salt_hex, wrapped, now]).map_err(|e| e.to_string())?;
    *state.unlocked_dek.lock().map_err(|e| e.to_string())? = Some(dek);
    Ok((dek_hex, salt_hex, wrapped))
}
