use crate::state::AppState;
use chrono::Utc;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use uuid::Uuid;

pub fn load_tokens_from_disk(data_dir: &Path) -> (Option<String>, Option<String>) {
    let path = data_dir.join("session_tauri.json");
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            return (
                val.get("accessToken").and_then(|v| v.as_str()).map(String::from),
                val.get("refreshToken").and_then(|v| v.as_str()).map(String::from),
            );
        }
    }
    (None, None)
}

pub fn save_tokens_to_disk(data_dir: &Path, access: &str, refresh: &str) {
    let path = data_dir.join("session_tauri.json");
    let body = json!({ "accessToken": access, "refreshToken": refresh }).to_string();
    let _ = fs::write(path, body);
}

pub fn clear_tokens_from_disk(data_dir: &Path) {
    let path = data_dir.join("session_tauri.json");
    let _ = fs::remove_file(path);
}

pub fn enqueue_sync(conn: &Connection, entity_type: &str, entity_id: &str, operation: &str, payload: &Value) {
    let has_user: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM account_state WHERE id = 1 AND user_id IS NOT NULL)",
            [],
            |r| r.get(0),
        )
        .unwrap_or(false);
    if !has_user {
        return;
    }

    let now = Utc::now().to_rfc3339();
    let _ = conn.execute(
        "DELETE FROM sync_queue WHERE entity_type = ? AND entity_id = ?",
        params![entity_type, entity_id],
    );
    let _ = conn.execute(
        "INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        params![
            entity_type,
            entity_id,
            operation,
            payload.to_string(),
            Uuid::new_v4().to_string(),
            now,
            now
        ],
    );
}

pub async fn http_json(
    server_url: &str,
    endpoint: &str,
    method: &str,
    body: Option<Value>,
    token: Option<&str>,
) -> Result<(u16, Value), String> {
    let client = reqwest::Client::new();
    let url = format!("{}{}", server_url.trim_end_matches('/'), endpoint);
    let mut req = match method {
        "POST" => client.post(&url),
        "DELETE" => client.delete(&url),
        _ => client.get(&url),
    };
    req = req.header("Content-Type", "application/json");
    if let Some(t) = token {
        req = req.header("Authorization", format!("Bearer {t}"));
    }
    if let Some(b) = body {
        req = req.json(&b);
    }

    let res = req.send().await.map_err(|e| format!("Network error: {e}"))?;
    let status = res.status().as_u16();
    let data = res.json::<Value>().await.unwrap_or_else(|_| json!({}));
    Ok((status, data))
}

pub async fn with_auth_request(
    state: &AppState,
    endpoint: &str,
    method: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let (server_url, access_opt, refresh_opt) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let url: String = conn
            .query_row("SELECT server_url FROM account_state WHERE id = 1", [], |r| r.get(0))
            .map_err(|_| "Not signed in to cloud sync".to_string())?;
        let toks = state.tokens.lock().map_err(|e| e.to_string())?;
        (url, toks.access_token.clone(), toks.refresh_token.clone())
    };

    let access = access_opt.ok_or_else(|| "Not signed in to cloud sync".to_string())?;
    let (status, data) = http_json(&server_url, endpoint, method, body.clone(), Some(&access)).await?;

    if status == 401 {
        if let Some(ref_tok) = refresh_opt {
            let (r_status, r_data) = http_json(
                &server_url,
                "/api/auth/refresh",
                "POST",
                Some(json!({ "refreshToken": ref_tok })),
                None,
            )
            .await?;
            if r_status >= 200 && r_status < 300 {
                let new_acc = r_data["accessToken"].as_str().unwrap_or("").to_string();
                let new_ref = r_data["refreshToken"].as_str().unwrap_or("").to_string();
                {
                    let mut toks = state.tokens.lock().map_err(|e| e.to_string())?;
                    toks.access_token = Some(new_acc.clone());
                    toks.refresh_token = Some(new_ref.clone());
                }
                save_tokens_to_disk(&state.data_dir, &new_acc, &new_ref);
                let (s2, d2) = http_json(&server_url, endpoint, method, body, Some(&new_acc)).await?;
                if s2 >= 200 && s2 < 300 {
                    return Ok(d2);
                }
                return Err(d2["error"].as_str().unwrap_or(&format!("HTTP {s2}")).to_string());
            }
        }
    }

    if status >= 200 && status < 300 {
        return Ok(data);
    }
    Err(data["error"].as_str().unwrap_or(&format!("HTTP {status}")).to_string())
}
