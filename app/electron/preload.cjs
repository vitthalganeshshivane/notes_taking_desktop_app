const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_GET_PLATFORM: 'window:getPlatform',
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',

  NOTES_LIST: 'notes:list',
  NOTES_GET: 'notes:get',
  NOTES_CREATE: 'notes:create',
  NOTES_UPDATE: 'notes:update',
  NOTES_SOFT_DELETE: 'notes:softDelete',
  NOTES_RESTORE: 'notes:restore',
  NOTES_PERMANENT_DELETE: 'notes:permanentDelete',
  NOTES_EMPTY_TRASH: 'notes:emptyTrash',

  WHITEBOARDS_LIST: 'whiteboards:list',
  WHITEBOARDS_GET: 'whiteboards:get',
  WHITEBOARDS_CREATE: 'whiteboards:create',
  WHITEBOARDS_UPDATE: 'whiteboards:update',
  WHITEBOARDS_SOFT_DELETE: 'whiteboards:softDelete',
  WHITEBOARDS_RESTORE: 'whiteboards:restore',
  WHITEBOARDS_PERMANENT_DELETE: 'whiteboards:permanentDelete',

  FOLDERS_LIST: 'folders:list',
  FOLDERS_CREATE: 'folders:create',
  FOLDERS_RENAME: 'folders:rename',
  FOLDERS_MOVE: 'folders:move',
  FOLDERS_DELETE: 'folders:delete',

  TAGS_LIST: 'tags:list',
  TAGS_CREATE: 'tags:create',
  TAGS_DELETE: 'tags:delete',
  TAGS_SET_FOR_NOTE: 'tags:setForNote',

  ATTACHMENTS_SAVE_IMAGE: 'attachments:saveImage',
  ATTACHMENTS_LIST_FOR_NOTE: 'attachments:listForNote',

  PREFERENCES_GET_ALL: 'preferences:getAll',
  PREFERENCES_SET: 'preferences:set',

  BACKUPS_LIST: 'backups:list',
  BACKUPS_CREATE: 'backups:create',
  BACKUPS_RESTORE: 'backups:restore',
  BACKUPS_EXPORT_WORKSPACE: 'backups:exportWorkspace',
  BACKUPS_IMPORT_WORKSPACE: 'backups:importWorkspace',
  NOTES_EXPORT_MARKDOWN: 'notes:exportMarkdown',
  NOTES_IMPORT_MARKDOWN: 'notes:importMarkdown',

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

  LIBRARIES_GET_CATEGORIES: 'libraries:getCategories',
  LIBRARIES_GET_ITEMS: 'libraries:getItems',
  LIBRARIES_PICK_AND_UPLOAD: 'libraries:pickAndUpload',

  VAULT_GET_STATUS: 'vault:getStatus',
  VAULT_SETUP: 'vault:setup',
  VAULT_UNLOCK: 'vault:unlock',
  VAULT_LOCK: 'vault:lock',
  VAULT_TOGGLE_ITEM_LOCK: 'vault:toggleItemLock',
  VAULT_RECOVER_WITH_OTP: 'vault:recoverWithOtp',
  AUTH_REQUEST_OTP: 'auth:requestOtp',
  AUTH_RESET_PASSWORD: 'auth:resetPassword'
};

const api = {
  window: {
    minimize: () => ipcRenderer.invoke(CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(CHANNELS.WINDOW_MAXIMIZE),
    close: () => ipcRenderer.invoke(CHANNELS.WINDOW_CLOSE),
    isMaximized: () => ipcRenderer.invoke(CHANNELS.WINDOW_IS_MAXIMIZED),
    getPlatform: () => ipcRenderer.invoke(CHANNELS.WINDOW_GET_PLATFORM),
    onMaximizedChange: (cb) => {
      const listener = (_event, isMax) => cb(isMax);
      ipcRenderer.on('window:maximizedChanged', listener);
      return () => ipcRenderer.removeListener('window:maximizedChanged', listener);
    }
  },
  shell: {
    openExternal: (url) => ipcRenderer.invoke(CHANNELS.SHELL_OPEN_EXTERNAL, url)
  },
  notes: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.NOTES_LIST, filter),
    get: (id) => ipcRenderer.invoke(CHANNELS.NOTES_GET, id),
    create: (payload) => ipcRenderer.invoke(CHANNELS.NOTES_CREATE, payload),
    update: (payload) => ipcRenderer.invoke(CHANNELS.NOTES_UPDATE, payload),
    softDelete: (id) => ipcRenderer.invoke(CHANNELS.NOTES_SOFT_DELETE, id),
    restore: (id) => ipcRenderer.invoke(CHANNELS.NOTES_RESTORE, id),
    permanentDelete: (id) => ipcRenderer.invoke(CHANNELS.NOTES_PERMANENT_DELETE, id),
    emptyTrash: () => ipcRenderer.invoke(CHANNELS.NOTES_EMPTY_TRASH),
    exportMarkdown: (payload) => ipcRenderer.invoke(CHANNELS.NOTES_EXPORT_MARKDOWN, payload),
    importMarkdown: (folderId) => ipcRenderer.invoke(CHANNELS.NOTES_IMPORT_MARKDOWN, folderId)
  },
  whiteboards: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_LIST, filter),
    get: (id) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_GET, id),
    create: (payload) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_CREATE, payload),
    update: (payload) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_UPDATE, payload),
    softDelete: (id) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_SOFT_DELETE, id),
    restore: (id) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_RESTORE, id),
    permanentDelete: (id) => ipcRenderer.invoke(CHANNELS.WHITEBOARDS_PERMANENT_DELETE, id)
  },
  folders: {
    list: () => ipcRenderer.invoke(CHANNELS.FOLDERS_LIST),
    create: (payload) => ipcRenderer.invoke(CHANNELS.FOLDERS_CREATE, payload),
    rename: (payload) => ipcRenderer.invoke(CHANNELS.FOLDERS_RENAME, payload),
    move: (payload) => ipcRenderer.invoke(CHANNELS.FOLDERS_MOVE, payload),
    delete: (id) => ipcRenderer.invoke(CHANNELS.FOLDERS_DELETE, id)
  },
  tags: {
    list: () => ipcRenderer.invoke(CHANNELS.TAGS_LIST),
    create: (payload) => ipcRenderer.invoke(CHANNELS.TAGS_CREATE, payload),
    delete: (id) => ipcRenderer.invoke(CHANNELS.TAGS_DELETE, id),
    setForNote: (payload) => ipcRenderer.invoke(CHANNELS.TAGS_SET_FOR_NOTE, payload)
  },
  attachments: {
    saveImage: (payload) => ipcRenderer.invoke(CHANNELS.ATTACHMENTS_SAVE_IMAGE, payload),
    listForNote: (noteId) => ipcRenderer.invoke(CHANNELS.ATTACHMENTS_LIST_FOR_NOTE, noteId)
  },
  preferences: {
    getAll: () => ipcRenderer.invoke(CHANNELS.PREFERENCES_GET_ALL),
    set: (key, value) => ipcRenderer.invoke(CHANNELS.PREFERENCES_SET, { key, value })
  },
  backups: {
    list: () => ipcRenderer.invoke(CHANNELS.BACKUPS_LIST),
    create: (type) => ipcRenderer.invoke(CHANNELS.BACKUPS_CREATE, type),
    restore: (id) => ipcRenderer.invoke(CHANNELS.BACKUPS_RESTORE, id),
    exportWorkspace: () => ipcRenderer.invoke(CHANNELS.BACKUPS_EXPORT_WORKSPACE),
    importWorkspace: () => ipcRenderer.invoke(CHANNELS.BACKUPS_IMPORT_WORKSPACE)
  },
  sync: {
    getStatus: () => ipcRenderer.invoke(CHANNELS.SYNC_GET_STATUS),
    signup: (payload) => ipcRenderer.invoke(CHANNELS.SYNC_SIGNUP, payload),
    login: (payload) => ipcRenderer.invoke(CHANNELS.SYNC_LOGIN, payload),
    logout: () => ipcRenderer.invoke(CHANNELS.SYNC_LOGOUT),
    now: () => ipcRenderer.invoke(CHANNELS.SYNC_NOW),
    getConflicts: () => ipcRenderer.invoke(CHANNELS.SYNC_GET_CONFLICTS),
    resolveConflict: (payload) => ipcRenderer.invoke(CHANNELS.SYNC_RESOLVE_CONFLICT, payload),
    createCloudBackup: () => ipcRenderer.invoke(CHANNELS.SYNC_CREATE_CLOUD_BACKUP),
    listCloudBackups: () => ipcRenderer.invoke(CHANNELS.SYNC_LIST_CLOUD_BACKUPS),
    restoreCloudBackup: (id) => ipcRenderer.invoke(CHANNELS.SYNC_RESTORE_CLOUD_BACKUP, id),
    exportAccount: () => ipcRenderer.invoke(CHANNELS.SYNC_EXPORT_ACCOUNT),
    deleteAccount: () => ipcRenderer.invoke(CHANNELS.SYNC_DELETE_ACCOUNT),
    generateMcpToken: () => ipcRenderer.invoke(CHANNELS.SYNC_GENERATE_MCP_TOKEN),
    revokeMcpToken: () => ipcRenderer.invoke(CHANNELS.SYNC_REVOKE_MCP_TOKEN)
  },
  libraries: {
    getCategories: () => ipcRenderer.invoke(CHANNELS.LIBRARIES_GET_CATEGORIES),
    getItems: (category) => ipcRenderer.invoke(CHANNELS.LIBRARIES_GET_ITEMS, category),
    pickAndUpload: (category) => ipcRenderer.invoke(CHANNELS.LIBRARIES_PICK_AND_UPLOAD, category)
  },
  vault: {
    getStatus: () => ipcRenderer.invoke(CHANNELS.VAULT_GET_STATUS),
    setup: (password) => ipcRenderer.invoke(CHANNELS.VAULT_SETUP, password),
    unlock: (password) => ipcRenderer.invoke(CHANNELS.VAULT_UNLOCK, password),
    lock: () => ipcRenderer.invoke(CHANNELS.VAULT_LOCK),
    toggleItemLock: (payload) => ipcRenderer.invoke(CHANNELS.VAULT_TOGGLE_ITEM_LOCK, payload),
    recoverWithOtp: (payload) => ipcRenderer.invoke(CHANNELS.VAULT_RECOVER_WITH_OTP, payload),
    requestOtp: (payload) => ipcRenderer.invoke(CHANNELS.AUTH_REQUEST_OTP, payload),
    resetAccountPassword: (payload) => ipcRenderer.invoke(CHANNELS.AUTH_RESET_PASSWORD, payload)
  },
  onMenuCommand: (cb) => {
    const listener = (_event, command) => cb(command);
    ipcRenderer.on('app:menuCommand', listener);
    return () => ipcRenderer.removeListener('app:menuCommand', listener);
  }
};

contextBridge.exposeInMainWorld('electronAPI', Object.freeze(api));
