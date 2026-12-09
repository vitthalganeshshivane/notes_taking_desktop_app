import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const { app, ipcMain, dialog, shell } = createRequire(import.meta.url)('electron');
import { IPC_CHANNELS } from '../../src/shared/constants/ipcChannels.js';
import {
  uuidSchema,
  noteCreateSchema,
  noteUpdateSchema,
  noteListFilterSchema,
  whiteboardCreateSchema,
  whiteboardUpdateSchema,
  whiteboardListFilterSchema,
  folderCreateSchema,
  folderRenameSchema,
  folderMoveSchema,
  tagCreateSchema,
  noteTagsSetSchema,
  preferenceSetSchema,
  authCredentialsSchema,
  resolveConflictSchema
} from '../../src/shared/validation/schemas.js';

export function registerIpcHandlers({
  windowManager,
  db,
  notesRepo,
  whiteboardsRepo,
  foldersRepo,
  tagsRepo,
  preferencesRepo,
  backupsRepo,
  syncRepo,
  syncService,
  attachmentsDir
}) {
  fs.mkdirSync(attachmentsDir, { recursive: true });

  // Window & Shell
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => windowManager.getWindow()?.minimize());
  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE, () => {
    const win = windowManager.getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => windowManager.getWindow()?.close());
  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, () => Boolean(windowManager.getWindow()?.isMaximized()));
  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_PLATFORM, () => process.platform);
  ipcMain.handle(IPC_CHANNELS.SHELL_OPEN_EXTERNAL, (_e, url) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      return shell.openExternal(url);
    }
    throw new Error('Blocked unsafe external URL');
  });

  // Notes
  ipcMain.handle(IPC_CHANNELS.NOTES_LIST, (_e, filter) => {
    const parsed = noteListFilterSchema.parse(filter || {});
    return {
      notes: notesRepo.list(parsed),
      counts: notesRepo.getCounts()
    };
  });
  ipcMain.handle(IPC_CHANNELS.NOTES_GET, (_e, id) => notesRepo.getById(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.NOTES_CREATE, (_e, payload) => notesRepo.create(noteCreateSchema.parse(payload || {})));
  ipcMain.handle(IPC_CHANNELS.NOTES_UPDATE, (_e, payload) => {
    const parsed = noteUpdateSchema.parse(payload);
    const { id, ...patch } = parsed;
    return notesRepo.update(id, patch);
  });
  ipcMain.handle(IPC_CHANNELS.NOTES_SOFT_DELETE, (_e, id) => notesRepo.softDelete(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.NOTES_RESTORE, (_e, id) => notesRepo.restore(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.NOTES_PERMANENT_DELETE, (_e, id) => notesRepo.permanentDelete(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.NOTES_EMPTY_TRASH, () => notesRepo.emptyTrash());

  // Whiteboards (Separate from Notes)
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_LIST, (_e, filter) =>
    whiteboardsRepo.list(whiteboardListFilterSchema.parse(filter || {}))
  );
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_GET, (_e, id) => whiteboardsRepo.getById(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_CREATE, (_e, payload) =>
    whiteboardsRepo.create(whiteboardCreateSchema.parse(payload || {}))
  );
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_UPDATE, (_e, payload) => {
    const { id, ...patch } = whiteboardUpdateSchema.parse(payload);
    return whiteboardsRepo.update(id, patch);
  });
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_SOFT_DELETE, (_e, id) => whiteboardsRepo.softDelete(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_RESTORE, (_e, id) => whiteboardsRepo.restore(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.WHITEBOARDS_PERMANENT_DELETE, (_e, id) =>
    whiteboardsRepo.permanentDelete(uuidSchema.parse(id))
  );

  ipcMain.handle(IPC_CHANNELS.NOTES_EXPORT_MARKDOWN, async (_e, { title, markdown }) => {
    const win = windowManager.getWindow();
    const safeName = (title || 'Untitled').replace(/[<>:"/\\|?*]+/g, '_');
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export Note as Markdown',
      defaultPath: `${safeName}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });
    if (canceled || !filePath) return { canceled: true };
    fs.writeFileSync(filePath, markdown || '', 'utf8');
    return { canceled: false, filePath };
  });

  ipcMain.handle(IPC_CHANNELS.NOTES_IMPORT_MARKDOWN, async (_e, folderId) => {
    const win = windowManager.getWindow();
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import Markdown File',
      properties: ['openFile'],
      filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]
    });
    if (canceled || !filePaths?.length) return { canceled: true };
    const raw = fs.readFileSync(filePaths[0], 'utf8');
    const baseName = path.basename(filePaths[0], path.extname(filePaths[0]));
    return { canceled: false, title: baseName, markdown: raw, folderId: folderId || null };
  });

  // Folders
  ipcMain.handle(IPC_CHANNELS.FOLDERS_LIST, () => foldersRepo.list());
  ipcMain.handle(IPC_CHANNELS.FOLDERS_CREATE, (_e, payload) => foldersRepo.create(folderCreateSchema.parse(payload)));
  ipcMain.handle(IPC_CHANNELS.FOLDERS_RENAME, (_e, payload) => {
    const { id, name } = folderRenameSchema.parse(payload);
    return foldersRepo.rename(id, name);
  });
  ipcMain.handle(IPC_CHANNELS.FOLDERS_MOVE, (_e, payload) => {
    const { id, parentId } = folderMoveSchema.parse(payload);
    return foldersRepo.move(id, parentId);
  });
  ipcMain.handle(IPC_CHANNELS.FOLDERS_DELETE, (_e, id) => foldersRepo.delete(uuidSchema.parse(id)));

  // Tags
  ipcMain.handle(IPC_CHANNELS.TAGS_LIST, () => tagsRepo.list());
  ipcMain.handle(IPC_CHANNELS.TAGS_CREATE, (_e, payload) => tagsRepo.create(tagCreateSchema.parse(payload)));
  ipcMain.handle(IPC_CHANNELS.TAGS_DELETE, (_e, id) => tagsRepo.delete(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.TAGS_SET_FOR_NOTE, (_e, payload) => {
    const { noteId, tagIds } = noteTagsSetSchema.parse(payload);
    return tagsRepo.setForNote(noteId, tagIds);
  });

  // Attachments
  ipcMain.handle(IPC_CHANNELS.ATTACHMENTS_SAVE_IMAGE, async (_e, { noteId, dataUrl, filename }) => {
    const safeNoteId = uuidSchema.parse(noteId);
    let buffer;
    let ext = '.png';
    let mimeType = 'image/png';
    let origName = filename || 'image.png';

    if (dataUrl) {
      const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
      if (!match) throw new Error('Invalid image data URL');
      mimeType = match[1];
      ext = `.${mimeType.split('/')[1].replace('jpeg', 'jpg')}`;
      buffer = Buffer.from(match[2], 'base64');
    } else {
      const win = windowManager.getWindow();
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: 'Insert Image',
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
      });
      if (canceled || !filePaths?.length) return { canceled: true };
      const chosen = filePaths[0];
      origName = path.basename(chosen);
      ext = path.extname(chosen).toLowerCase() || '.png';
      mimeType = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
      buffer = fs.readFileSync(chosen);
    }

    if (buffer.length > 10 * 1024 * 1024) {
      throw new Error('Image exceeds 10MB limit');
    }

    const id = crypto.randomUUID();
    const destPath = path.join(attachmentsDir, `${id}${ext}`);
    fs.writeFileSync(destPath, buffer);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO attachments (id, note_id, filename, mime_type, size_bytes, local_path, sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, safeNoteId, origName, mimeType, buffer.length, destPath, sha256, now);

    const base64Uri = `data:${mimeType};base64,${buffer.toString('base64')}`;
    return { canceled: false, id, filename: origName, src: base64Uri, sizeBytes: buffer.length };
  });

  ipcMain.handle(IPC_CHANNELS.ATTACHMENTS_LIST_FOR_NOTE, (_e, noteId) => {
    return db.prepare('SELECT * FROM attachments WHERE note_id = ? AND deleted_at IS NULL').all(uuidSchema.parse(noteId));
  });

  // Preferences
  ipcMain.handle(IPC_CHANNELS.PREFERENCES_GET_ALL, () => preferencesRepo.getAll());
  ipcMain.handle(IPC_CHANNELS.PREFERENCES_SET, (_e, payload) => {
    const { key, value } = preferenceSetSchema.parse(payload);
    const updated = preferencesRepo.set(key, value);
    if (key === 'launchAtStartup' && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: Boolean(value) });
    }
    return updated;
  });

  // Backups
  ipcMain.handle(IPC_CHANNELS.BACKUPS_LIST, () => backupsRepo.list());
  ipcMain.handle(IPC_CHANNELS.BACKUPS_CREATE, (_e, type) => backupsRepo.createBackup(type === 'auto' ? 'auto' : 'manual'));
  ipcMain.handle(IPC_CHANNELS.BACKUPS_RESTORE, (_e, id) => backupsRepo.restoreBackup(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.BACKUPS_EXPORT_WORKSPACE, async () => {
    const win = windowManager.getWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export Workspace',
      defaultPath: `notes-workspace-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON Workspace', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { canceled: true };
    return { canceled: false, ...backupsRepo.exportWorkspaceToFile(filePath) };
  });
  ipcMain.handle(IPC_CHANNELS.BACKUPS_IMPORT_WORKSPACE, async () => {
    const win = windowManager.getWindow();
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import Workspace',
      properties: ['openFile'],
      filters: [{ name: 'JSON Workspace', extensions: ['json'] }]
    });
    if (canceled || !filePaths?.length) return { canceled: true };
    return { canceled: false, ...backupsRepo.importWorkspaceFromFile(filePaths[0]) };
  });

  // Sync & Cloud Account
  ipcMain.handle(IPC_CHANNELS.SYNC_GET_STATUS, () => syncService.getStatus());
  ipcMain.handle(IPC_CHANNELS.SYNC_SIGNUP, (_e, payload) => syncService.signup(authCredentialsSchema.parse(payload)));
  ipcMain.handle(IPC_CHANNELS.SYNC_LOGIN, (_e, payload) => syncService.login(authCredentialsSchema.parse(payload)));
  ipcMain.handle(IPC_CHANNELS.SYNC_LOGOUT, () => syncService.logout());
  ipcMain.handle(IPC_CHANNELS.SYNC_NOW, () => syncService.syncNow());
  ipcMain.handle(IPC_CHANNELS.SYNC_GET_CONFLICTS, () => syncRepo.getConflicts());
  ipcMain.handle(IPC_CHANNELS.SYNC_RESOLVE_CONFLICT, (_e, payload) => {
    const { conflictNoteId, resolution } = resolveConflictSchema.parse(payload);
    const conflictNote = notesRepo.getById(conflictNoteId);
    if (!conflictNote) throw new Error('Conflict note not found');

    if (resolution === 'discard_conflict') {
      notesRepo.softDelete(conflictNoteId);
    } else if (resolution === 'keep_conflict_as_primary' && conflictNote.conflict_of_id) {
      notesRepo.update(conflictNote.conflict_of_id, {
        title: conflictNote.title.replace(/^\[Conflict\]\s*/, ''),
        contentJson: conflictNote.content_json,
        contentText: conflictNote.content_text
      });
      notesRepo.softDelete(conflictNoteId);
    } else {
      // keep_both: clear conflict flag so it becomes a regular note
      db.prepare('UPDATE notes SET is_conflict_copy = 0, conflict_of_id = NULL, title = ? WHERE id = ?').run(
        conflictNote.title.replace(/^\[Conflict\]\s*/, '') + ' (Copy)',
        conflictNoteId
      );
    }
    return { resolved: true };
  });
  ipcMain.handle(IPC_CHANNELS.SYNC_CREATE_CLOUD_BACKUP, () => syncService.createCloudBackup());
  ipcMain.handle(IPC_CHANNELS.SYNC_LIST_CLOUD_BACKUPS, () => syncService.listCloudBackups());
  ipcMain.handle(IPC_CHANNELS.SYNC_RESTORE_CLOUD_BACKUP, (_e, id) => syncService.restoreCloudBackup(uuidSchema.parse(id)));
  ipcMain.handle(IPC_CHANNELS.SYNC_EXPORT_ACCOUNT, () => syncService.exportAccount());
  ipcMain.handle(IPC_CHANNELS.SYNC_DELETE_ACCOUNT, () => syncService.deleteAccount());

  // Cloud Icon Libraries
  ipcMain.handle(IPC_CHANNELS.LIBRARIES_GET_CATEGORIES, () => syncService.getLibraryCategories());
  ipcMain.handle(IPC_CHANNELS.LIBRARIES_GET_ITEMS, (_e, category) => {
    if (typeof category !== 'string' || !category.trim()) throw new Error('Invalid category');
    return syncService.getLibraryItems(category.trim());
  });
  ipcMain.handle(IPC_CHANNELS.LIBRARIES_PICK_AND_UPLOAD, async (_e, category) => {
    if (typeof category !== 'string' || !category.trim()) throw new Error('Category name is required');
    const win = windowManager.getWindow();
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Select .excalidrawlib File to Upload',
      properties: ['openFile'],
      filters: [{ name: 'Excalidraw Library', extensions: ['excalidrawlib', 'json'] }]
    });
    if (canceled || !filePaths?.length) return { canceled: true };
    const rawJson = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    const result = await syncService.uploadLibrary({ category: category.trim(), rawJson });
    return { canceled: false, ...result };
  });
}
