import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';

export function installTauriBridgeAPI() {
  if (typeof window === 'undefined' || !window.__TAURI_INTERNALS__) return false;

  const appWindow = getCurrentWindow();
  const call = async (cmd, args) => {
    try {
      return await invoke(cmd, args);
    } catch (err) {
      if (err instanceof Error) throw err;
      throw new Error(typeof err === 'string' ? err : err?.message || String(err));
    }
  };

  const api = {
    window: {
      minimize: () => appWindow.minimize(),
      maximize: () => appWindow.toggleMaximize(),
      close: () => appWindow.close(),
      isMaximized: () => appWindow.isMaximized(),
      getPlatform: () => call('window_get_platform'),
      onMaximizedChange: (cb) => {
        let unlisten = null;
        appWindow
          .onResized(async () => {
            try {
              const max = await appWindow.isMaximized();
              cb(max);
            } catch {
              // ignore
            }
          })
          .then((fn) => {
            unlisten = fn;
          })
          .catch(() => {});
        return () => {
          if (unlisten) unlisten();
        };
      }
    },
    shell: {
      openExternal: (url) => openUrl(url)
    },
    notes: {
      list: (filter) => call('notes_list', { filter }),
      get: (id) => call('notes_get', { id }),
      create: (payload) => call('notes_create', { payload }),
      update: (payload) => call('notes_update', { payload }),
      softDelete: (id) => call('notes_soft_delete', { id }),
      restore: (id) => call('notes_restore', { id }),
      permanentDelete: (id) => call('notes_permanent_delete', { id }),
      emptyTrash: () => call('notes_empty_trash'),
      exportMarkdown: async ({ title, markdown }) => {
        const safeName = (title || 'note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
        const filePath = await save({
          title: 'Export Note as Markdown',
          defaultPath: `${safeName}.md`,
          filters: [{ name: 'Markdown', extensions: ['md', 'txt'] }]
        });
        if (!filePath) return { canceled: true };
        return call('notes_export_markdown_to_file', { filePath, markdown });
      },
      exportDocx: async ({ title, blob }) => {
        const safeName = (title || 'note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
        const filePath = await save({
          title: 'Export Note as Word Document',
          defaultPath: `${safeName}.docx`,
          filters: [{ name: 'Word Document', extensions: ['docx'] }]
        });
        if (!filePath) return { canceled: true };
        const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
        return call('notes_export_binary_file', { filePath, bytes });
      },
      importMarkdown: async (folderId) => {
        const selected = await open({
          title: 'Import Markdown File',
          multiple: false,
          filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]
        });
        if (!selected) return { canceled: true };
        const filePath = Array.isArray(selected) ? selected[0] : selected;
        return call('notes_import_markdown_from_file', { filePath, folderId });
      }
    },
    whiteboards: {
      list: (filter) => call('whiteboards_list', { filter }),
      get: (id) => call('whiteboards_get', { id }),
      create: (payload) => call('whiteboards_create', { payload }),
      update: (payload) => call('whiteboards_update', { payload }),
      softDelete: (id) => call('whiteboards_soft_delete', { id }),
      restore: (id) => call('whiteboards_restore', { id }),
      permanentDelete: (id) => call('whiteboards_permanent_delete', { id })
    },
    folders: {
      list: () => call('folders_list'),
      create: (payload) => call('folders_create', { payload }),
      rename: (payload) => call('folders_rename', { payload }),
      move: (payload) => call('folders_move', { payload }),
      delete: (id) => call('folders_delete', { id })
    },
    tags: {
      list: () => call('tags_list'),
      create: (payload) => call('tags_create', { payload }),
      delete: (id) => call('tags_delete', { id }),
      setForNote: (payload) => call('tags_set_for_note', { payload })
    },
    attachments: {
      saveImage: async (payload) => {
        if (payload?.filePath) {
          return call('attachments_save_image', { payload });
        }
        const selected = await open({
          title: 'Insert Image',
          multiple: false,
          filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
        });
        if (!selected) return { canceled: true };
        const filePath = Array.isArray(selected) ? selected[0] : selected;
        return call('attachments_save_image', { payload: { ...payload, filePath } });
      },
      listForNote: (noteId) => call('attachments_list_for_note', { noteId })
    },
    preferences: {
      getAll: () => call('preferences_get_all'),
      set: (key, value) => call('preferences_set', { payload: { key, value } })
    },
    backups: {
      list: () => call('backups_list'),
      create: (type) => call('backups_create', { backupType: type }),
      restore: (id) => call('backups_restore', { id }),
      exportWorkspace: async () => {
        const filePath = await save({
          title: 'Export Workspace',
          defaultPath: `notes-workspace-${new Date().toISOString().slice(0, 10)}.json`,
          filters: [{ name: 'JSON Workspace', extensions: ['json'] }]
        });
        if (!filePath) return { canceled: true };
        return call('backups_export_workspace_to_file', { filePath });
      },
      importWorkspace: async () => {
        const selected = await open({
          title: 'Import Workspace',
          multiple: false,
          filters: [{ name: 'JSON Workspace', extensions: ['json'] }]
        });
        if (!selected) return { canceled: true };
        const filePath = Array.isArray(selected) ? selected[0] : selected;
        return call('backups_import_workspace_from_file', { filePath });
      }
    },
    sync: {
      getStatus: () => call('sync_get_status'),
      signup: (payload) => call('sync_signup', { payload }),
      login: (payload) => call('sync_login', { payload }),
      logout: () => call('sync_logout'),
      now: () => call('sync_now'),
      getConflicts: () => call('sync_get_conflicts'),
      resolveConflict: (payload) => call('sync_resolve_conflict', { payload }),
      createCloudBackup: () => call('sync_create_cloud_backup'),
      listCloudBackups: () => call('sync_list_cloud_backups'),
      restoreCloudBackup: (id) => call('sync_restore_cloud_backup', { id }),
      exportAccount: () => call('sync_export_account'),
      deleteAccount: () => call('sync_delete_account'),
      generateMcpToken: () => call('sync_generate_mcp_token'),
      revokeMcpToken: () => call('sync_revoke_mcp_token')
    },
    libraries: {
      getCategories: () => call('libraries_get_categories'),
      getItems: (category) => call('libraries_get_items', { category }),
      pickAndUpload: async (category) => {
        const selected = await open({
          title: 'Select .excalidrawlib File to Upload',
          multiple: false,
          filters: [{ name: 'Excalidraw Library', extensions: ['excalidrawlib', 'json'] }]
        });
        if (!selected) return { canceled: true };
        const filePath = Array.isArray(selected) ? selected[0] : selected;
        return call('libraries_upload_file', { category, filePath });
      }
    },
    vault: {
      getStatus: () => call('vault_get_status'),
      setup: (password) => call('vault_setup', { password }),
      unlock: (password) => call('vault_unlock', { password }),
      lock: () => call('vault_lock'),
      toggleItemLock: (payload) => call('vault_toggle_item_lock', { payload }),
      recoverWithOtp: (payload) => call('vault_recover_with_otp', { payload }),
      requestOtp: (payload) => call('auth_request_otp', { payload }),
      resetAccountPassword: (payload) => call('auth_reset_password', { payload })
    },
    onMenuCommand: () => () => {}
  };

  window.electronAPI = Object.freeze(api);
  return true;
}
