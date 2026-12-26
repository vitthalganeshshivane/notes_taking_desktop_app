use crate::commands_core::{fetch_note_by_id, setup_vault_local};
use crate::crypto::{aes_gcm_encrypt, derive_key};
use crate::state::AppState;
use crate::sync::{
    clear_tokens_from_disk, enqueue_sync, http_json, save_tokens_to_disk, with_auth_request,
};
use chrono::Utc;
use rand::RngCore;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use tauri::State;
use uuid::Uuid;

fn get_account_state(conn: &Connection) -> Option<Value> {
    conn.query_row("SELECT * FROM account_state WHERE id = 1", [], |r| {
        Ok(json!({
            "id": r.get::<_, i64>("id")?,
            "user_id": r.get::<_, Option<String>>("user_id")?,
            "email": r.get::<_, Option<String>>("email")?,
            "display_name": r.get::<_, Option<String>>("display_name")?,
            "server_url": r.get::<_, Option<String>>("server_url")?,
            "last_sync_cursor": r.get::<_, i64>("last_sync_cursor")?,
            "last_sync_at": r.get::<_, Option<String>>("last_sync_at")?,
            "workspace_linked_at": r.get::<_, Option<String>>("workspace_linked_at")?
        }))
    })
    .ok()
}

fn count_pending_local(conn: &Connection) -> Value {
    let notes: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM notes WHERE cloud_revision = 0 AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let folders: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM folders WHERE cloud_revision = 0 AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let whiteboards: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM whiteboards WHERE cloud_revision = 0 AND deleted_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let queued: i64 = conn
        .query_row("SELECT COUNT(*) FROM sync_queue", [], |r| r.get(0))
        .unwrap_or(0);
    json!({
        "unsyncedNotes": notes,
        "unsyncedFolders": folders,
        "unsyncedWhiteboards": whiteboards,
        "queuedCount": queued
    })
}

fn get_conflicts_list(conn: &Connection) -> Vec<Value> {
    let mut stmt = match conn.prepare(
        "SELECT c.*, p.title AS primary_title, p.content_text AS primary_text, p.updated_at AS primary_updated_at
         FROM notes c
         LEFT JOIN notes p ON p.id = c.conflict_of_id
         WHERE c.is_conflict_copy = 1 AND c.deleted_at IS NULL
         ORDER BY c.updated_at DESC",
    ) {
        Ok(s) => s,
        Err(_) => return vec![],
    };
    let rows = stmt
        .query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>("id")?,
                "title": r.get::<_, String>("title")?,
                "content_json": r.get::<_, String>("content_json")?,
                "content_text": r.get::<_, String>("content_text")?,
                "folder_id": r.get::<_, Option<String>>("folder_id")?,
                "conflict_of_id": r.get::<_, Option<String>>("conflict_of_id")?,
                "updated_at": r.get::<_, String>("updated_at")?,
                "primary_title": r.get::<_, Option<String>>("primary_title")?,
                "primary_text": r.get::<_, Option<String>>("primary_text")?,
                "primary_updated_at": r.get::<_, Option<String>>("primary_updated_at")?
            }))
        })
        .ok();
    match rows {
        Some(iter) => iter.filter_map(|x| x.ok()).collect(),
        None => vec![],
    }
}

fn set_account_state_db(
    conn: &Connection,
    user_id: &str,
    email: &str,
    display_name: &str,
    server_url: &str,
) -> Result<(), String> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO account_state (id, user_id, email, display_name, server_url, last_sync_cursor, workspace_linked_at)
         VALUES (1, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           email = excluded.email,
           display_name = excluded.display_name,
           server_url = excluded.server_url,
           workspace_linked_at = COALESCE(account_state.workspace_linked_at, excluded.workspace_linked_at)",
        params![user_id, email, display_name, server_url, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn enqueue_all_unsynced(conn: &Connection) -> i64 {
    let now = Utc::now().to_rfc3339();
    let mut count = 0i64;

    if let Ok(mut stmt) = conn.prepare("SELECT id, name, parent_id, sort_order, created_at, updated_at, deleted_at, local_revision, cloud_revision FROM folders WHERE cloud_revision = 0") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                json!({
                    "id": r.get::<_, String>(0)?,
                    "name": r.get::<_, String>(1)?,
                    "parent_id": r.get::<_, Option<String>>(2)?,
                    "sort_order": r.get::<_, i64>(3)?,
                    "created_at": r.get::<_, String>(4)?,
                    "updated_at": r.get::<_, String>(5)?,
                    "deleted_at": r.get::<_, Option<String>>(6)?,
                    "local_revision": r.get::<_, i64>(7)?,
                    "cloud_revision": r.get::<_, i64>(8)?
                }),
            ))
        }) {
            for item in rows.flatten() {
                let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM sync_queue WHERE entity_type = 'folder' AND entity_id = ?)", params![item.0], |r| r.get(0)).unwrap_or(false);
                if !exists {
                    let _ = conn.execute(
                        "INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at) VALUES ('folder', ?, 'upsert', ?, ?, ?, ?)",
                        params![item.0, item.1.to_string(), Uuid::new_v4().to_string(), now, now],
                    );
                    count += 1;
                }
            }
        }
    }

    if let Ok(mut stmt) = conn.prepare("SELECT id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision FROM notes WHERE cloud_revision = 0 AND is_conflict_copy = 0") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                json!({
                    "id": r.get::<_, String>(0)?,
                    "title": r.get::<_, String>(1)?,
                    "content_json": r.get::<_, String>(2)?,
                    "content_text": r.get::<_, String>(3)?,
                    "folder_id": r.get::<_, Option<String>>(4)?,
                    "is_pinned": r.get::<_, i64>(5)?,
                    "is_favorite": r.get::<_, i64>(6)?,
                    "is_archived": r.get::<_, i64>(7)?,
                    "is_encrypted": r.get::<_, i64>(8)?,
                    "created_at": r.get::<_, String>(9)?,
                    "updated_at": r.get::<_, String>(10)?,
                    "deleted_at": r.get::<_, Option<String>>(11)?,
                    "local_revision": r.get::<_, i64>(12)?,
                    "cloud_revision": r.get::<_, i64>(13)?
                }),
            ))
        }) {
            for item in rows.flatten() {
                let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM sync_queue WHERE entity_type = 'note' AND entity_id = ?)", params![item.0], |r| r.get(0)).unwrap_or(false);
                if !exists {
                    let _ = conn.execute(
                        "INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at) VALUES ('note', ?, 'upsert', ?, ?, ?, ?)",
                        params![item.0, item.1.to_string(), Uuid::new_v4().to_string(), now, now],
                    );
                    count += 1;
                }
            }
        }
    }

    if let Ok(mut stmt) = conn.prepare("SELECT id, title, scene_json, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision FROM whiteboards WHERE cloud_revision = 0") {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                json!({
                    "id": r.get::<_, String>(0)?,
                    "title": r.get::<_, String>(1)?,
                    "scene_json": r.get::<_, String>(2)?,
                    "is_pinned": r.get::<_, i64>(3)?,
                    "is_favorite": r.get::<_, i64>(4)?,
                    "is_encrypted": r.get::<_, i64>(5)?,
                    "created_at": r.get::<_, String>(6)?,
                    "updated_at": r.get::<_, String>(7)?,
                    "deleted_at": r.get::<_, Option<String>>(8)?,
                    "local_revision": r.get::<_, i64>(9)?,
                    "cloud_revision": r.get::<_, i64>(10)?
                }),
            ))
        }) {
            for item in rows.flatten() {
                let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM sync_queue WHERE entity_type = 'whiteboard' AND entity_id = ?)", params![item.0], |r| r.get(0)).unwrap_or(false);
                if !exists {
                    let _ = conn.execute(
                        "INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at) VALUES ('whiteboard', ?, 'upsert', ?, ?, ?, ?)",
                        params![item.0, item.1.to_string(), Uuid::new_v4().to_string(), now, now],
                    );
                    count += 1;
                }
            }
        }
    }

    count
}

fn apply_remote_change(conn: &Connection, change: &Value) {
    let entity_type = change.get("entityType").and_then(|v| v.as_str()).unwrap_or("");
    let doc = match change.get("doc") {
        Some(d) if !d.is_null() => d,
        _ => return,
    };
    let doc_id = match doc.get("_id").and_then(|v| v.as_str()) {
        Some(id) => id,
        None => return,
    };
    let now = Utc::now().to_rfc3339();
    let rev = doc.get("revision").and_then(|v| v.as_i64()).unwrap_or(1);
    let created_at = doc.get("createdAt").and_then(|v| v.as_str()).unwrap_or(&now);
    let updated_at = doc.get("updatedAt").and_then(|v| v.as_str()).unwrap_or(&now);
    let deleted_at = doc.get("deletedAt").and_then(|v| v.as_str());

    match entity_type {
        "folder" => {
            let name = doc.get("name").and_then(|v| v.as_str()).unwrap_or("Untitled Folder");
            let parent_id = doc.get("parentId").and_then(|v| v.as_str());
            let sort_order = doc.get("sortOrder").and_then(|v| v.as_i64()).unwrap_or(0);
            let _ = conn.execute(
                "INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, deleted_at, local_revision, cloud_revision)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name, parent_id = excluded.parent_id, sort_order = excluded.sort_order,
                   updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, cloud_revision = excluded.cloud_revision",
                params![doc_id, name, parent_id, sort_order, created_at, updated_at, deleted_at, rev],
            );
        }
        "note" => {
            let title = doc.get("title").and_then(|v| v.as_str()).unwrap_or("");
            let content_json = doc
                .get("contentJson")
                .and_then(|v| v.as_str())
                .unwrap_or("{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\"}]}");
            let content_text = doc.get("contentText").and_then(|v| v.as_str()).unwrap_or("");
            let folder_id = doc.get("folderId").and_then(|v| v.as_str());
            let is_pinned = if doc.get("isPinned").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let is_favorite = if doc.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let is_archived = if doc.get("isArchived").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let is_encrypted = if doc.get("isEncrypted").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let _ = conn.execute(
                "INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                 ON CONFLICT(id) DO UPDATE SET
                   title = excluded.title, content_json = excluded.content_json, content_text = excluded.content_text,
                   folder_id = excluded.folder_id, is_pinned = excluded.is_pinned, is_favorite = excluded.is_favorite,
                   is_archived = excluded.is_archived, is_encrypted = excluded.is_encrypted, updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at, cloud_revision = excluded.cloud_revision",
                params![doc_id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, deleted_at, rev],
            );
        }
        "whiteboard" => {
            let title = doc.get("title").and_then(|v| v.as_str()).unwrap_or("Untitled Whiteboard");
            let scene_json = doc
                .get("sceneJson")
                .and_then(|v| v.as_str())
                .unwrap_or("{\"elements\":[],\"appState\":{},\"files\":{}}");
            let is_pinned = if doc.get("isPinned").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let is_favorite = if doc.get("isFavorite").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let is_encrypted = if doc.get("isEncrypted").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 };
            let _ = conn.execute(
                "INSERT INTO whiteboards (id, title, scene_json, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                 ON CONFLICT(id) DO UPDATE SET
                   title = excluded.title, scene_json = excluded.scene_json, is_pinned = excluded.is_pinned,
                   is_favorite = excluded.is_favorite, is_encrypted = excluded.is_encrypted, updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at, cloud_revision = excluded.cloud_revision",
                params![doc_id, title, scene_json, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, rev],
            );
        }
        _ => {}
    }
}

#[tauri::command]
pub fn sync_get_status(state: State<AppState>) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let account = get_account_state(&conn);
    let connected = account
        .as_ref()
        .and_then(|a| a.get("user_id"))
        .and_then(|v| v.as_str())
        .is_some();
    let pending = count_pending_local(&conn);
    let conflicts = get_conflicts_list(&conn);
    let is_syncing = *state.is_syncing.lock().map_err(|e| e.to_string())?;
    let last_error = state.last_sync_error.lock().map_err(|e| e.to_string())?.clone();
    Ok(json!({
        "connected": connected,
        "account": account,
        "pending": pending,
        "conflictCount": conflicts.len(),
        "isSyncing": is_syncing,
        "lastError": last_error,
        "secureStorageAvailable": true
    }))
}

async fn do_sync_now(state: &AppState) -> Result<Value, String> {
    let (user_id, mut cursor) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        match get_account_state(&conn) {
            Some(a) if a.get("user_id").and_then(|v| v.as_str()).is_some() => (
                a["user_id"].as_str().unwrap_or("").to_string(),
                a["last_sync_cursor"].as_i64().unwrap_or(0),
            ),
            _ => return Ok(json!({ "skipped": true, "reason": "Not signed in" })),
        }
    };
    let _ = user_id;

    {
        let mut syncing = state.is_syncing.lock().map_err(|e| e.to_string())?;
        if *syncing {
            return Ok(json!({ "skipped": true, "reason": "Sync already in progress" }));
        }
        *syncing = true;
    }
    *state.last_sync_error.lock().map_err(|e| e.to_string())? = None;

    let result: Result<Value, String> = async {
        let mut pushed = 0i64;
        let mut pulled = 0i64;
        let mut conflicts_created = 0i64;

        loop {
            let batch: Vec<Value> = {
                let conn = state.db.lock().map_err(|e| e.to_string())?;
                let mut stmt = conn
                    .prepare("SELECT id, entity_type, entity_id, operation, payload_json, idempotency_key FROM sync_queue ORDER BY id ASC LIMIT 30")
                    .map_err(|e| e.to_string())?;
                let rows = stmt
                    .query_map([], |r| {
                        let qid: i64 = r.get(0)?;
                        let etype: String = r.get(1)?;
                        let eid: String = r.get(2)?;
                        let op: String = r.get(3)?;
                        let pjson: String = r.get(4)?;
                        let ikey: String = r.get(5)?;
                        Ok((qid, etype, eid, op, pjson, ikey))
                    })
                    .map_err(|e| e.to_string())?;

                let mut items = Vec::new();
                for row in rows.flatten() {
                    let mut payload: Value = serde_json::from_str(&row.4).unwrap_or_else(|_| json!({}));
                    let live_rev: Option<i64> = match row.1.as_str() {
                        "note" => conn.query_row("SELECT cloud_revision FROM notes WHERE id = ?", params![row.2], |r| r.get(0)).ok(),
                        "folder" => conn.query_row("SELECT cloud_revision FROM folders WHERE id = ?", params![row.2], |r| r.get(0)).ok(),
                        "whiteboard" => conn.query_row("SELECT cloud_revision FROM whiteboards WHERE id = ?", params![row.2], |r| r.get(0)).ok(),
                        _ => None,
                    };
                    if let Some(rev) = live_rev {
                        if let Some(obj) = payload.as_object_mut() {
                            obj.insert("cloud_revision".into(), json!(rev));
                        }
                    }
                    items.push(json!({
                        "queueId": row.0,
                        "entityType": row.1,
                        "entityId": row.2,
                        "operation": row.3,
                        "idempotencyKey": row.5,
                        "payload": payload
                    }));
                }
                items
            };

            if batch.is_empty() {
                break;
            }

            let push_res = with_auth_request(state, "/api/sync/push", "POST", Some(json!({ "items": batch }))).await?;
            let results = push_res.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default();

            let mut had_error = false;
            {
                let conn = state.db.lock().map_err(|e| e.to_string())?;
                for res_item in &results {
                    let status = res_item.get("status").and_then(|v| v.as_str()).unwrap_or("");
                    let qid = res_item.get("queueId").and_then(|v| v.as_i64()).unwrap_or(0);
                    let etype = res_item.get("entityType").and_then(|v| v.as_str()).unwrap_or("");
                    let eid = res_item.get("entityId").and_then(|v| v.as_str()).unwrap_or("");

                    if status == "accepted" {
                        let rev = res_item.get("revision").and_then(|v| v.as_i64());
                        let _ = conn.execute("DELETE FROM sync_queue WHERE id = ?", params![qid]);
                        if let Some(r) = rev {
                            match etype {
                                "note" => { let _ = conn.execute("UPDATE notes SET cloud_revision = ? WHERE id = ?", params![r, eid]); }
                                "folder" => { let _ = conn.execute("UPDATE folders SET cloud_revision = ? WHERE id = ?", params![r, eid]); }
                                "whiteboard" => { let _ = conn.execute("UPDATE whiteboards SET cloud_revision = ? WHERE id = ?", params![r, eid]); }
                                _ => {}
                            }
                        }
                        pushed += 1;
                    } else if status == "conflict" {
                        if etype == "note" {
                            if let Some(local_note) = fetch_note_by_id(&conn, eid) {
                                if let Some(server_doc) = res_item.get("serverDoc").filter(|v| !v.is_null()) {
                                    let l_title = local_note["title"].as_str().unwrap_or("");
                                    let l_json = local_note["content_json"].as_str().unwrap_or("");
                                    let s_title = server_doc["title"].as_str().unwrap_or("");
                                    let s_json = server_doc["contentJson"].as_str().unwrap_or("");
                                    let json_equal = match (
                                        serde_json::from_str::<Value>(l_json),
                                        serde_json::from_str::<Value>(s_json),
                                    ) {
                                        (Ok(a), Ok(b)) => a == b,
                                        _ => l_json == s_json,
                                    };
                                    if l_title != s_title || !json_equal {
                                        let cid = Uuid::new_v4().to_string();
                                        let now = Utc::now().to_rfc3339();
                                        let _ = conn.execute(
                                            "INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_conflict_copy, conflict_of_id, created_at, updated_at, local_revision, cloud_revision)
                                             VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, 1, 0)",
                                            params![
                                                cid,
                                                format!("[Conflict] {}", if l_title.is_empty() { "Untitled" } else { l_title }),
                                                l_json,
                                                local_note["content_text"].as_str().unwrap_or(""),
                                                local_note["folder_id"].as_str(),
                                                if local_note["is_pinned"].as_bool().unwrap_or(false) { 1 } else { 0 },
                                                if local_note["is_favorite"].as_bool().unwrap_or(false) { 1 } else { 0 },
                                                eid,
                                                local_note["created_at"].as_str().unwrap_or(&now),
                                                now
                                            ],
                                        );
                                        let _ = conn.execute(
                                            "UPDATE notes SET title = ?, content_json = ?, content_text = ?, folder_id = ?, is_pinned = ?, is_favorite = ?, is_archived = ?, deleted_at = ?, updated_at = ?, cloud_revision = ?, local_revision = local_revision + 1 WHERE id = ?",
                                            params![
                                                s_title,
                                                s_json,
                                                server_doc["contentText"].as_str().unwrap_or(""),
                                                server_doc["folderId"].as_str(),
                                                if server_doc["isPinned"].as_bool().unwrap_or(false) { 1 } else { 0 },
                                                if server_doc["isFavorite"].as_bool().unwrap_or(false) { 1 } else { 0 },
                                                if server_doc["isArchived"].as_bool().unwrap_or(false) { 1 } else { 0 },
                                                server_doc["deletedAt"].as_str(),
                                                server_doc["updatedAt"].as_str().unwrap_or(&now),
                                                server_doc["revision"].as_i64().unwrap_or(1),
                                                eid
                                            ],
                                        );
                                        conflicts_created += 1;
                                    }
                                }
                            }
                        }
                        let srev = res_item.get("serverDoc").and_then(|d| d.get("revision")).and_then(|v| v.as_i64());
                        let _ = conn.execute("DELETE FROM sync_queue WHERE id = ?", params![qid]);
                        if let Some(r) = srev {
                            if etype == "note" {
                                let _ = conn.execute("UPDATE notes SET cloud_revision = ? WHERE id = ?", params![r, eid]);
                            }
                        }
                    } else {
                        had_error = true;
                        let err_msg = res_item.get("error").and_then(|v| v.as_str()).unwrap_or("Unknown push error");
                        let _ = conn.execute(
                            "UPDATE sync_queue SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?",
                            params![err_msg, Utc::now().to_rfc3339(), qid],
                        );
                    }
                }
            }
            if had_error {
                break;
            }
        }

        let mut has_more = true;
        while has_more {
            let pull_res = with_auth_request(state, &format!("/api/sync/pull?cursor={cursor}&limit=100"), "GET", None).await?;
            let changes = pull_res.get("changes").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let next_cursor = pull_res.get("nextCursor").and_then(|v| v.as_i64()).unwrap_or(cursor);
            has_more = pull_res.get("hasMore").and_then(|v| v.as_bool()).unwrap_or(false);

            {
                let conn = state.db.lock().map_err(|e| e.to_string())?;
                for ch in &changes {
                    apply_remote_change(&conn, ch);
                    pulled += 1;
                }
                cursor = next_cursor;
                let _ = conn.execute(
                    "UPDATE account_state SET last_sync_cursor = ?, last_sync_at = ? WHERE id = 1",
                    params![cursor, Utc::now().to_rfc3339()],
                );
            }
        }

        Ok(json!({
            "ok": true,
            "pushed": pushed,
            "pulled": pulled,
            "conflictsCreated": conflicts_created,
            "cursor": cursor
        }))
    }
    .await;

    *state.is_syncing.lock().map_err(|e| e.to_string())? = false;
    if let Err(ref e) = result {
        *state.last_sync_error.lock().map_err(|e| e.to_string())? = Some(e.clone());
    }
    result
}

#[tauri::command]
pub async fn sync_signup(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let server_url = payload.get("serverUrl").and_then(|v| v.as_str()).ok_or("Missing serverUrl")?.to_string();
    let email = payload.get("email").and_then(|v| v.as_str()).ok_or("Missing email")?.to_string();
    let password = payload.get("password").and_then(|v| v.as_str()).ok_or("Missing password")?.to_string();
    let display_name = payload.get("displayName").and_then(|v| v.as_str()).unwrap_or("").to_string();

    let pending_before = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        count_pending_local(&conn)
    };

    let (status, data) = http_json(
        &server_url,
        "/api/auth/signup",
        "POST",
        Some(json!({ "email": email, "password": password, "displayName": display_name })),
        None,
    )
    .await?;
    if status < 200 || status >= 300 {
        return Err(data["error"].as_str().unwrap_or(&format!("HTTP {status}")).to_string());
    }

    let access = data["accessToken"].as_str().unwrap_or("").to_string();
    let refresh = data["refreshToken"].as_str().unwrap_or("").to_string();
    {
        let mut toks = state.tokens.lock().map_err(|e| e.to_string())?;
        toks.access_token = Some(access.clone());
        toks.refresh_token = Some(refresh.clone());
    }
    save_tokens_to_disk(&state.data_dir, &access, &refresh);

    let enqueued = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        set_account_state_db(
            &conn,
            data["user"]["id"].as_str().unwrap_or(""),
            data["user"]["email"].as_str().unwrap_or(&email),
            data["user"]["displayName"].as_str().unwrap_or(&display_name),
            &server_url,
        )?;
        enqueue_all_unsynced(&conn)
    };

    let sync_result = do_sync_now(&state).await?;
    Ok(json!({
        "user": data["user"],
        "initialLocalRecords": pending_before,
        "enqueued": enqueued,
        "syncResult": sync_result
    }))
}

#[tauri::command]
pub async fn sync_login(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let server_url = payload.get("serverUrl").and_then(|v| v.as_str()).ok_or("Missing serverUrl")?.to_string();
    let email = payload.get("email").and_then(|v| v.as_str()).ok_or("Missing email")?.to_string();
    let password = payload.get("password").and_then(|v| v.as_str()).ok_or("Missing password")?.to_string();

    let pending_before = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        count_pending_local(&conn)
    };

    let (status, data) = http_json(
        &server_url,
        "/api/auth/login",
        "POST",
        Some(json!({ "email": email, "password": password })),
        None,
    )
    .await?;
    if status < 200 || status >= 300 {
        return Err(data["error"].as_str().unwrap_or(&format!("HTTP {status}")).to_string());
    }

    let access = data["accessToken"].as_str().unwrap_or("").to_string();
    let refresh = data["refreshToken"].as_str().unwrap_or("").to_string();
    {
        let mut toks = state.tokens.lock().map_err(|e| e.to_string())?;
        toks.access_token = Some(access.clone());
        toks.refresh_token = Some(refresh.clone());
    }
    save_tokens_to_disk(&state.data_dir, &access, &refresh);

    let enqueued = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        set_account_state_db(
            &conn,
            data["user"]["id"].as_str().unwrap_or(""),
            data["user"]["email"].as_str().unwrap_or(&email),
            data["user"]["displayName"].as_str().unwrap_or(""),
            &server_url,
        )?;
        enqueue_all_unsynced(&conn)
    };

    let sync_result = do_sync_now(&state).await?;
    Ok(json!({
        "user": data["user"],
        "initialLocalRecords": pending_before,
        "enqueued": enqueued,
        "syncResult": sync_result
    }))
}

#[tauri::command]
pub async fn sync_logout(state: State<'_, AppState>) -> Result<Value, String> {
    let (server_url_opt, refresh_opt) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let url = conn
            .query_row("SELECT server_url FROM account_state WHERE id = 1", [], |r| r.get::<_, Option<String>>(0))
            .ok()
            .flatten();
        let ref_tok = state.tokens.lock().map_err(|e| e.to_string())?.refresh_token.clone();
        (url, ref_tok)
    };

    if let (Some(url), Some(ref_tok)) = (server_url_opt, refresh_opt) {
        let _ = http_json(&url, "/api/auth/logout", "POST", Some(json!({ "refreshToken": ref_tok })), None).await;
    }

    {
        let mut toks = state.tokens.lock().map_err(|e| e.to_string())?;
        toks.access_token = None;
        toks.refresh_token = None;
    }
    clear_tokens_from_disk(&state.data_dir);

    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let _ = conn.execute("DELETE FROM account_state WHERE id = 1", []);
    let _ = conn.execute("DELETE FROM sync_queue", []);
    *state.last_sync_error.lock().map_err(|e| e.to_string())? = None;

    Ok(json!({ "loggedOut": true }))
}

#[tauri::command]
pub async fn sync_now(state: State<'_, AppState>) -> Result<Value, String> {
    do_sync_now(&state).await
}

#[tauri::command]
pub fn sync_get_conflicts(state: State<AppState>) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    Ok(get_conflicts_list(&conn))
}

#[tauri::command]
pub fn sync_resolve_conflict(state: State<AppState>, payload: Value) -> Result<Value, String> {
    let conflict_id = payload.get("conflictNoteId").and_then(|v| v.as_str()).ok_or("Missing conflictNoteId")?;
    let resolution = payload.get("resolution").and_then(|v| v.as_str()).ok_or("Missing resolution")?;
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let conflict = fetch_note_by_id(&conn, conflict_id).ok_or("Conflict note not found")?;
    let now = Utc::now().to_rfc3339();

    if resolution == "discard_conflict" {
        let cloud_rev = conflict.get("cloud_revision").and_then(|v| v.as_i64()).unwrap_or(0);
        if cloud_rev == 0 {
            conn.execute("DELETE FROM notes WHERE id = ?", params![conflict_id])
                .map_err(|e| e.to_string())?;
        } else {
            conn.execute("UPDATE notes SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, now, conflict_id])
                .map_err(|e| e.to_string())?;
            if let Some(n) = fetch_note_by_id(&conn, conflict_id) {
                enqueue_sync(&conn, "note", conflict_id, "upsert", &n);
            }
        }
    } else if resolution == "keep_conflict_as_primary" {
        if let Some(primary_id) = conflict.get("conflict_of_id").and_then(|v| v.as_str()) {
            let new_title = conflict["title"].as_str().unwrap_or("").trim_start_matches("[Conflict] ").to_string();
            conn.execute(
                "UPDATE notes SET title = ?, content_json = ?, content_text = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?",
                params![new_title, conflict["content_json"].as_str().unwrap_or(""), conflict["content_text"].as_str().unwrap_or(""), now, primary_id],
            )
            .map_err(|e| e.to_string())?;
            if let Some(p) = fetch_note_by_id(&conn, primary_id) {
                enqueue_sync(&conn, "note", primary_id, "upsert", &p);
            }
        }
        conn.execute("UPDATE notes SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?", params![now, now, conflict_id])
            .map_err(|e| e.to_string())?;
    } else {
        let new_title = format!("{} (Copy)", conflict["title"].as_str().unwrap_or("").trim_start_matches("[Conflict] "));
        conn.execute("UPDATE notes SET is_conflict_copy = 0, conflict_of_id = NULL, title = ? WHERE id = ?", params![new_title, conflict_id])
            .map_err(|e| e.to_string())?;
    }
    Ok(json!({ "resolved": true }))
}

#[tauri::command]
pub async fn sync_create_cloud_backup(state: State<'_, AppState>) -> Result<Value, String> {
    let (count, snapshot_json) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn.prepare("SELECT * FROM notes WHERE deleted_at IS NULL").map_err(|e| e.to_string())?;
        let notes: Vec<Value> = stmt
            .query_map([], |r| crate::commands_core::row_to_note(&conn, r))
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();
        let len = notes.len();
        let snap = json!({ "createdAt": Utc::now().to_rfc3339(), "notes": notes }).to_string();
        (len, snap)
    };
    with_auth_request(&state, "/api/backups", "POST", Some(json!({ "noteCount": count, "snapshotJson": snapshot_json }))).await
}

#[tauri::command]
pub async fn sync_list_cloud_backups(state: State<'_, AppState>) -> Result<Value, String> {
    with_auth_request(&state, "/api/backups", "GET", None).await
}

#[tauri::command]
pub async fn sync_restore_cloud_backup(state: State<'_, AppState>, id: String) -> Result<Value, String> {
    with_auth_request(&state, &format!("/api/backups/{id}/restore"), "POST", None).await
}

#[tauri::command]
pub async fn sync_export_account(state: State<'_, AppState>) -> Result<Value, String> {
    with_auth_request(&state, "/api/account/export", "GET", None).await
}

#[tauri::command]
pub async fn sync_delete_account(state: State<'_, AppState>) -> Result<Value, String> {
    let res = with_auth_request(&state, "/api/account", "DELETE", None).await?;
    {
        let mut toks = state.tokens.lock().map_err(|e| e.to_string())?;
        toks.access_token = None;
        toks.refresh_token = None;
    }
    clear_tokens_from_disk(&state.data_dir);
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let _ = conn.execute("DELETE FROM account_state WHERE id = 1", []);
    let _ = conn.execute("DELETE FROM sync_queue", []);
    Ok(res)
}

#[tauri::command]
pub async fn sync_generate_mcp_token(state: State<'_, AppState>) -> Result<Value, String> {
    with_auth_request(&state, "/api/account/mcp-token", "POST", None).await
}

#[tauri::command]
pub async fn sync_revoke_mcp_token(state: State<'_, AppState>) -> Result<Value, String> {
    with_auth_request(&state, "/api/account/mcp-token", "DELETE", None).await
}

#[tauri::command]
pub async fn libraries_get_categories(state: State<'_, AppState>) -> Result<Value, String> {
    with_auth_request(&state, "/api/libraries/categories", "GET", None).await
}

#[tauri::command]
pub async fn libraries_get_items(state: State<'_, AppState>, category: String) -> Result<Value, String> {
    with_auth_request(&state, &format!("/api/libraries?category={}", url_encode(&category)), "GET", None).await
}

#[tauri::command]
pub async fn libraries_upload_file(state: State<'_, AppState>, category: String, file_path: String) -> Result<Value, String> {
    let raw = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let raw_json: Value = serde_json::from_str(&raw).map_err(|e| format!("Invalid JSON library file: {e}"))?;
    let (key_name, list) = if let Some(arr) = raw_json.get("libraryItems").and_then(|v| v.as_array()) {
        ("libraryItems", arr.clone())
    } else if let Some(arr) = raw_json.get("library").and_then(|v| v.as_array()) {
        ("library", arr.clone())
    } else {
        return Err("Selected file contains no Excalidraw library items".into());
    };
    if list.is_empty() {
        return Err("Selected file contains no Excalidraw library items".into());
    }

    let mut uploaded_total = 0usize;
    for (idx, chunk) in list.chunks(40).enumerate() {
        let mut body = serde_json::Map::new();
        body.insert("category".into(), json!(category));
        body.insert(key_name.into(), Value::Array(chunk.to_vec()));
        body.insert("replaceCategory".into(), json!(idx == 0));
        let res = with_auth_request(&state, "/api/libraries/upload", "POST", Some(Value::Object(body))).await?;
        uploaded_total += res.get("uploadedCount").and_then(|v| v.as_u64()).unwrap_or(chunk.len() as u64) as usize;
    }
    Ok(json!({ "canceled": false, "category": category, "uploadedCount": uploaded_total }))
}

#[tauri::command]
pub async fn vault_setup(state: State<'_, AppState>, password: String) -> Result<Value, String> {
    let (dek_hex, salt_hex, wrapped) = setup_vault_local(&state, &password)?;
    let _ = with_auth_request(
        &state,
        "/api/vault/escrow",
        "POST",
        Some(json!({
            "dekHex": dek_hex,
            "passwordSalt": salt_hex,
            "wrappedDekByPassword": wrapped
        })),
    )
    .await;
    Ok(json!({ "configured": true, "unlocked": true }))
}

#[tauri::command]
pub async fn vault_recover_with_otp(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let otp = payload.get("otp").and_then(|v| v.as_str()).ok_or("Missing otp")?;
    let new_password = payload.get("newPassword").and_then(|v| v.as_str()).ok_or("Missing newPassword")?;
    if new_password.len() < 6 {
        return Err("Encryption password must be at least 6 characters".into());
    }

    let res = with_auth_request(&state, "/api/vault/recover", "POST", Some(json!({ "otp": otp }))).await?;
    let dek_hex = res.get("dekHex").and_then(|v| v.as_str()).ok_or("Invalid recovery response from server")?.to_string();
    let dek_bytes = hex::decode(&dek_hex).map_err(|e| e.to_string())?;
    if dek_bytes.len() != 32 {
        return Err("Recovered DEK length invalid".into());
    }
    let mut dek_arr = [0u8; 32];
    dek_arr.copy_from_slice(&dek_bytes);

    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let salt_hex = hex::encode(salt);
    let kek = derive_key(new_password, &salt_hex)?;
    let wrapped = aes_gcm_encrypt(&kek, &dek_hex)?;
    let now = Utc::now().to_rfc3339();

    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO vault_config (id, password_salt, wrapped_dek, kdf_algo, updated_at)
             VALUES (1, ?, ?, 'scrypt-v1', ?)
             ON CONFLICT(id) DO UPDATE SET password_salt = excluded.password_salt, wrapped_dek = excluded.wrapped_dek, updated_at = excluded.updated_at",
            params![salt_hex, wrapped, now],
        )
        .map_err(|e| e.to_string())?;
    }
    *state.unlocked_dek.lock().map_err(|e| e.to_string())? = Some(dek_arr);

    let _ = with_auth_request(
        &state,
        "/api/vault/escrow",
        "POST",
        Some(json!({
            "dekHex": dek_hex,
            "passwordSalt": salt_hex,
            "wrappedDekByPassword": wrapped
        })),
    )
    .await;

    Ok(json!({ "configured": true, "unlocked": true }))
}

#[tauri::command]
pub async fn auth_request_otp(state: State<'_, AppState>, payload: Value) -> Result<Value, String> {
    let (acc_url, acc_email) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let u = conn.query_row("SELECT server_url FROM account_state WHERE id = 1", [], |r| r.get::<_, Option<String>>(0)).ok().flatten();
        let e = conn.query_row("SELECT email FROM account_state WHERE id = 1", [], |r| r.get::<_, Option<String>>(0)).ok().flatten();
        (u, e)
    };
    let server_url = payload.get("serverUrl").and_then(|v| v.as_str()).map(String::from).or(acc_url).ok_or("Server URL is required to send OTP")?;
    let email = payload.get("email").and_then(|v| v.as_str()).map(String::from).or(acc_email).ok_or("Email is required to send OTP")?;
    let purpose = payload.get("purpose").and_then(|v| v.as_str()).unwrap_or("password_reset");

    let (status, data) = http_json(&server_url, "/api/auth/otp/request", "POST", Some(json!({ "email": email, "purpose": purpose })), None).await?;
    if status < 200 || status >= 300 {
        return Err(data["error"].as_str().unwrap_or(&format!("HTTP {status}")).to_string());
    }
    Ok(data)
}

#[tauri::command]
pub async fn auth_reset_password(payload: Value) -> Result<Value, String> {
    let server_url = payload.get("serverUrl").and_then(|v| v.as_str()).ok_or("Missing serverUrl")?;
    let email = payload.get("email").and_then(|v| v.as_str()).ok_or("Missing email")?;
    let otp = payload.get("otp").and_then(|v| v.as_str()).ok_or("Missing otp")?;
    let new_password = payload.get("newPassword").and_then(|v| v.as_str()).ok_or("Missing newPassword")?;

    let (status, data) = http_json(
        server_url,
        "/api/auth/password/reset",
        "POST",
        Some(json!({ "email": email, "otp": otp, "newPassword": new_password })),
        None,
    )
    .await?;
    if status < 200 || status >= 300 {
        return Err(data["error"].as_str().unwrap_or(&format!("HTTP {status}")).to_string());
    }
    Ok(data)
}

#[tauri::command]
pub fn backups_export_workspace_to_file(state: State<AppState>, file_path: String) -> Result<Value, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut folders = Vec::new();
    if let Ok(mut st) = conn.prepare("SELECT id, name, parent_id, sort_order, created_at, updated_at, deleted_at FROM folders") {
        if let Ok(rows) = st.query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "parent_id": r.get::<_, Option<String>>(2)?,
                "sort_order": r.get::<_, i64>(3)?, "created_at": r.get::<_, String>(4)?, "updated_at": r.get::<_, String>(5)?, "deleted_at": r.get::<_, Option<String>>(6)?
            }))
        }) {
            folders = rows.flatten().collect();
        }
    }
    let mut notes = Vec::new();
    if let Ok(mut st) = conn.prepare("SELECT * FROM notes") {
        if let Ok(rows) = st.query_map([], |r| crate::commands_core::row_to_note(&conn, r)) {
            notes = rows.flatten().collect();
        }
    }
    let export_obj = json!({
        "version": 1,
        "exportedAt": Utc::now().to_rfc3339(),
        "folders": folders,
        "notes": notes
    });
    fs::write(&file_path, serde_json::to_string_pretty(&export_obj).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(json!({ "canceled": false, "filePath": file_path, "noteCount": notes.len() }))
}

#[tauri::command]
pub fn backups_import_workspace_from_file(state: State<AppState>, file_path: String) -> Result<Value, String> {
    let raw = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let data: Value = serde_json::from_str(&raw).map_err(|e| format!("Invalid workspace JSON: {e}"))?;
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();

    let mut imported_folders = 0;
    if let Some(folders) = data.get("folders").and_then(|v| v.as_array()) {
        for f in folders {
            if let Some(id) = f.get("id").and_then(|v| v.as_str()) {
                let res = conn.execute(
                    "INSERT OR IGNORE INTO folders (id, name, parent_id, sort_order, created_at, updated_at, deleted_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)",
                    params![
                        id,
                        f.get("name").and_then(|v| v.as_str()).unwrap_or("Folder"),
                        f.get("parent_id").and_then(|v| v.as_str()),
                        f.get("sort_order").and_then(|v| v.as_i64()).unwrap_or(0),
                        f.get("created_at").and_then(|v| v.as_str()).unwrap_or(&now),
                        f.get("updated_at").and_then(|v| v.as_str()).unwrap_or(&now),
                        f.get("deleted_at").and_then(|v| v.as_str())
                    ],
                );
                if matches!(res, Ok(1)) {
                    imported_folders += 1;
                }
            }
        }
    }

    let mut imported_notes = 0;
    if let Some(notes) = data.get("notes").and_then(|v| v.as_array()) {
        for n in notes {
            if let Some(id) = n.get("id").and_then(|v| v.as_str()) {
                let res = conn.execute(
                    "INSERT OR IGNORE INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, created_at, updated_at, deleted_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)",
                    params![
                        id,
                        n.get("title").and_then(|v| v.as_str()).unwrap_or(""),
                        n.get("content_json").and_then(|v| v.as_str()).unwrap_or("{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\"}]}"),
                        n.get("content_text").and_then(|v| v.as_str()).unwrap_or(""),
                        n.get("folder_id").and_then(|v| v.as_str()),
                        if n.get("is_pinned").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 },
                        if n.get("is_favorite").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 },
                        if n.get("is_archived").and_then(|v| v.as_bool()).unwrap_or(false) { 1 } else { 0 },
                        n.get("created_at").and_then(|v| v.as_str()).unwrap_or(&now),
                        n.get("updated_at").and_then(|v| v.as_str()).unwrap_or(&now),
                        n.get("deleted_at").and_then(|v| v.as_str())
                    ],
                );
                if matches!(res, Ok(1)) {
                    imported_notes += 1;
                }
            }
        }
    }

    Ok(json!({ "canceled": false, "importedNotes": imported_notes, "importedFolders": imported_folders }))
}

#[tauri::command]
pub fn notes_export_markdown_to_file(file_path: String, markdown: String) -> Result<Value, String> {
    fs::write(&file_path, markdown).map_err(|e| e.to_string())?;
    Ok(json!({ "canceled": false, "filePath": file_path }))
}

#[tauri::command]
pub fn notes_export_binary_file(file_path: String, bytes: Vec<u8>) -> Result<Value, String> {
    fs::write(&file_path, &bytes).map_err(|e| e.to_string())?;
    Ok(json!({ "canceled": false, "filePath": file_path }))
}

#[tauri::command]
pub fn notes_import_markdown_from_file(state: State<AppState>, file_path: String, folder_id: Option<String>) -> Result<Value, String> {
    let md = fs::read_to_string(&file_path).map_err(|e| e.to_string())?;
    let mut lines = md.lines();
    let mut title = Path::new(&file_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported Note")
        .to_string();
    let mut body_lines = Vec::new();
    if let Some(first) = lines.next() {
        if let Some(stripped) = first.strip_prefix("# ") {
            title = stripped.trim().to_string();
        } else {
            body_lines.push(first);
        }
    }
    for l in lines {
        body_lines.push(l);
    }
    let body_text = body_lines.join("\n").trim().to_string();
    let content_json = json!({
        "type": "doc",
        "content": body_text.split("\n\n").map(|p| json!({
            "type": "paragraph",
            "content": if p.trim().is_empty() { vec![] } else { vec![json!({ "type": "text", "text": p })] }
        })).collect::<Vec<_>>()
    })
    .to_string();

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO notes (id, title, content_json, content_text, folder_id, created_at, updated_at, local_revision, cloud_revision) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)",
        params![id, title, content_json, body_text, folder_id, now, now],
    )
    .map_err(|e| e.to_string())?;
    let note = fetch_note_by_id(&conn, &id).ok_or("Failed to fetch imported note")?;
    enqueue_sync(&conn, "note", &id, "upsert", &note);
    Ok(json!({ "canceled": false, "note": note }))
}

#[tauri::command]
pub fn attachments_list_for_note(state: State<AppState>, note_id: String) -> Result<Vec<Value>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare("SELECT id, note_id, filename, mime_type, size_bytes, local_path, created_at FROM attachments WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![note_id], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "note_id": r.get::<_, String>(1)?,
                "filename": r.get::<_, String>(2)?,
                "mime_type": r.get::<_, String>(3)?,
                "size_bytes": r.get::<_, i64>(4)?,
                "local_path": r.get::<_, String>(5)?,
                "created_at": r.get::<_, String>(6)?
            }))
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}
