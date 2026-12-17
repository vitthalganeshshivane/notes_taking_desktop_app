export const IPC_CHANNELS = Object.freeze({
  // Window & Shell
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_GET_PLATFORM: 'window:getPlatform',
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',

  // Notes
  NOTES_LIST: 'notes:list',
  NOTES_GET: 'notes:get',
  NOTES_CREATE: 'notes:create',
  NOTES_UPDATE: 'notes:update',
  NOTES_SOFT_DELETE: 'notes:softDelete',
  NOTES_RESTORE: 'notes:restore',
  NOTES_PERMANENT_DELETE: 'notes:permanentDelete',
  NOTES_EMPTY_TRASH: 'notes:emptyTrash',
  NOTES_SEARCH: 'notes:search',

  // Whiteboards (Separate from Notes)
  WHITEBOARDS_LIST: 'whiteboards:list',
  WHITEBOARDS_GET: 'whiteboards:get',
  WHITEBOARDS_CREATE: 'whiteboards:create',
  WHITEBOARDS_UPDATE: 'whiteboards:update',
  WHITEBOARDS_SOFT_DELETE: 'whiteboards:softDelete',
  WHITEBOARDS_RESTORE: 'whiteboards:restore',
  WHITEBOARDS_PERMANENT_DELETE: 'whiteboards:permanentDelete',

  // Folders
  FOLDERS_LIST: 'folders:list',
  FOLDERS_CREATE: 'folders:create',
  FOLDERS_RENAME: 'folders:rename',
  FOLDERS_MOVE: 'folders:move',
  FOLDERS_DELETE: 'folders:delete',

  // Tags
  TAGS_LIST: 'tags:list',
  TAGS_CREATE: 'tags:create',
  TAGS_DELETE: 'tags:delete',
  TAGS_SET_FOR_NOTE: 'tags:setForNote',

  // Attachments
  ATTACHMENTS_SAVE_IMAGE: 'attachments:saveImage',
  ATTACHMENTS_LIST_FOR_NOTE: 'attachments:listForNote',

  // Preferences
  PREFERENCES_GET_ALL: 'preferences:getAll',
  PREFERENCES_SET: 'preferences:set',

  // Backups & Export
  BACKUPS_LIST: 'backups:list',
  BACKUPS_CREATE: 'backups:create',
  BACKUPS_RESTORE: 'backups:restore',
  BACKUPS_EXPORT_WORKSPACE: 'backups:exportWorkspace',
  BACKUPS_IMPORT_WORKSPACE: 'backups:importWorkspace',
  NOTES_EXPORT_MARKDOWN: 'notes:exportMarkdown',
  NOTES_IMPORT_MARKDOWN: 'notes:importMarkdown',

  // Sync & Cloud Account
  SYNC_GET_STATUS: 'sync:getStatus',
  SYNC_SIGNUP: 'sync:signup',
  SYNC_LOGIN: 'sync:login',
  SYNC_LOGOUT: 'sync:logout',
  SYNC_NOW: 'sync:now',
  SYNC_GET_CONFLICTS: 'sync:getConflicts',
  SYNC_RESOLVE_CONFLICT: 'sync:resolveConflict',
  SYNC_CREATE_CLOUD_BACKUP: 'sync:createCloudBackup',
  SYNC_LIST_CLOUD_BACKUPS: 'sync:listCloudBackups',
  SYNC_RESTORE_CLOUD_BACKUP: 'sync:restoreCloudBackup',
  SYNC_EXPORT_ACCOUNT: 'sync:exportAccount',
  SYNC_DELETE_ACCOUNT: 'sync:deleteAccount',
  SYNC_GENERATE_MCP_TOKEN: 'sync:generateMcpToken',
  SYNC_REVOKE_MCP_TOKEN: 'sync:revokeMcpToken',

  // Cloud Icon Libraries
  LIBRARIES_GET_CATEGORIES: 'libraries:getCategories',
  LIBRARIES_GET_ITEMS: 'libraries:getItems',
  LIBRARIES_PICK_AND_UPLOAD: 'libraries:pickAndUpload',

  // Vault Encryption & Email OTP Recovery
  VAULT_GET_STATUS: 'vault:getStatus',
  VAULT_SETUP: 'vault:setup',
  VAULT_UNLOCK: 'vault:unlock',
  VAULT_LOCK: 'vault:lock',
  VAULT_TOGGLE_ITEM_LOCK: 'vault:toggleItemLock',
  VAULT_RECOVER_WITH_OTP: 'vault:recoverWithOtp',
  AUTH_REQUEST_OTP: 'auth:requestOtp',
  AUTH_RESET_PASSWORD: 'auth:resetPassword'
});
