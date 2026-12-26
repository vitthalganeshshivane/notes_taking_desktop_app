mod commands_core;
mod commands_sync;
mod crypto;
mod db;
mod state;
mod sync;

use state::{AppState, SessionTokens};
use std::fs;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to resolve app data directory");
            let backup_dir = data_dir.join("backups");
            let attachments_dir = data_dir.join("attachments");
            let _ = fs::create_dir_all(&data_dir);
            let _ = fs::create_dir_all(&backup_dir);
            let _ = fs::create_dir_all(&attachments_dir);

            let db_path = data_dir.join("notes.db");
            let conn = db::open_and_migrate(&db_path).expect("Failed to initialize SQLite database");
            let (access, refresh) = sync::load_tokens_from_disk(&data_dir);

            app.manage(AppState {
                db: Mutex::new(conn),
                unlocked_dek: Mutex::new(None),
                tokens: Mutex::new(SessionTokens {
                    access_token: access,
                    refresh_token: refresh,
                }),
                data_dir,
                backup_dir,
                attachments_dir,
                is_syncing: Mutex::new(false),
                last_sync_error: Mutex::new(None),
            });

            if let (Ok(show_i), Ok(quit_i)) = (
                MenuItem::with_id(app, "show", "Show Notes", true, None::<&str>),
                MenuItem::with_id(app, "quit", "Quit Notes", true, None::<&str>),
            ) {
                if let Ok(menu) = Menu::with_items(app, &[&show_i, &quit_i]) {
                    let mut tray_builder = TrayIconBuilder::new().menu(&menu);
                    if let Some(icon) = app.default_window_icon().cloned() {
                        tray_builder = tray_builder.icon(icon);
                    }
                    let _ = tray_builder
                        .on_menu_event(|app, event| match event.id.as_ref() {
                            "show" => {
                                if let Some(win) = app.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                            "quit" => app.exit(0),
                            _ => {}
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                let app = tray.app_handle();
                                if let Some(win) = app.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                        })
                        .build(app);
                }
            }

            #[cfg(windows)]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.with_webview(|webview| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings5;
                    use windows_core::Interface;
                    if let Ok(core) = webview.controller().CoreWebView2() {
                        if let Ok(settings) = core.Settings() {
                            let _ = settings.SetIsZoomControlEnabled(true);
                            if let Ok(settings5) = settings.cast::<ICoreWebView2Settings5>() {
                                let _ = settings5.SetIsPinchZoomEnabled(true);
                            }
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands_core::window_get_platform,
            commands_core::notes_list,
            commands_core::notes_get,
            commands_core::notes_create,
            commands_core::notes_update,
            commands_core::notes_soft_delete,
            commands_core::notes_restore,
            commands_core::notes_permanent_delete,
            commands_core::notes_empty_trash,
            commands_core::whiteboards_list,
            commands_core::whiteboards_get,
            commands_core::whiteboards_create,
            commands_core::whiteboards_update,
            commands_core::whiteboards_soft_delete,
            commands_core::whiteboards_restore,
            commands_core::whiteboards_permanent_delete,
            commands_core::folders_list,
            commands_core::folders_create,
            commands_core::folders_rename,
            commands_core::folders_move,
            commands_core::folders_delete,
            commands_core::tags_list,
            commands_core::tags_create,
            commands_core::tags_delete,
            commands_core::tags_set_for_note,
            commands_core::preferences_get_all,
            commands_core::preferences_set,
            commands_core::backups_list,
            commands_core::backups_create,
            commands_core::backups_restore,
            commands_core::vault_get_status,
            commands_core::vault_unlock,
            commands_core::vault_lock,
            commands_core::vault_toggle_item_lock,
            commands_core::attachments_save_image,
            commands_sync::sync_get_status,
            commands_sync::sync_signup,
            commands_sync::sync_login,
            commands_sync::sync_logout,
            commands_sync::sync_now,
            commands_sync::sync_get_conflicts,
            commands_sync::sync_resolve_conflict,
            commands_sync::sync_create_cloud_backup,
            commands_sync::sync_list_cloud_backups,
            commands_sync::sync_restore_cloud_backup,
            commands_sync::sync_export_account,
            commands_sync::sync_delete_account,
            commands_sync::sync_generate_mcp_token,
            commands_sync::sync_revoke_mcp_token,
            commands_sync::libraries_get_categories,
            commands_sync::libraries_get_items,
            commands_sync::libraries_upload_file,
            commands_sync::vault_setup,
            commands_sync::vault_recover_with_otp,
            commands_sync::auth_request_otp,
            commands_sync::auth_reset_password,
            commands_sync::backups_export_workspace_to_file,
            commands_sync::backups_import_workspace_from_file,
            commands_sync::notes_export_markdown_to_file,
            commands_sync::notes_export_binary_file,
            commands_sync::notes_import_markdown_from_file,
            commands_sync::attachments_list_for_note
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
