import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { app, BrowserWindow } = createRequire(import.meta.url)('electron');
import { openDatabase, checkIntegrity } from '../database/db.js';
import { createNotesRepo } from '../database/repositories/notesRepo.js';
import { createWhiteboardsRepo } from '../database/repositories/whiteboardsRepo.js';
import { createFoldersRepo } from '../database/repositories/foldersRepo.js';
import { createTagsRepo } from '../database/repositories/tagsRepo.js';
import { createPreferencesRepo } from '../database/repositories/preferencesRepo.js';
import { createBackupsRepo } from '../database/repositories/backupsRepo.js';
import { createSyncRepo } from '../database/repositories/syncRepo.js';
import { createTokenStore } from './services/tokenStore.js';
import { createSyncService } from './services/syncService.js';
import { createCryptoService } from './services/cryptoService.js';
import { createWindowManager } from './window/windowManager.js';
import { registerIpcHandlers } from './ipc/registerHandlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

// Avoid harmless Windows GPU shader disk cache lock errors in dev/multiple instances
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

let db = null;
let autoBackupTimer = null;
let windowManager = null;

function seedInitialWelcomeNote(notesRepo, foldersRepo) {
  const counts = notesRepo.getCounts();
  if (counts.all > 0 || counts.trash > 0 || counts.archived > 0) return;

  const folder = foldersRepo.create({ name: 'Getting Started' });
  const welcomeDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Welcome to ' },
          { type: 'text', marks: [{ type: 'bold' }], text: 'Notes' },
          {
            type: 'text',
            text: ' — a fast, local-first desktop workspace inspired by Apple Notes and macOS.'
          }
        ]
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Key Capabilities' }]
      },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Local SQLite persistence with automatic backups' }] }]
          },
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Switch between Liquid Glass & Sequoia Classic themes in Settings' }] }]
          },
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Optional encrypted cloud sync & conflict protection' }] }]
          }
        ]
      }
    ]
  };

  notesRepo.create({
    title: 'Welcome to Notes',
    contentJson: JSON.stringify(welcomeDoc),
    contentText:
      'Welcome to Notes — a fast, local-first desktop workspace inspired by Apple Notes and macOS. Key Capabilities: Local SQLite persistence with automatic backups, Switch between Liquid Glass & Sequoia Classic themes in Settings, Optional encrypted cloud sync & conflict protection.',
    folderId: folder.id,
    isPinned: true
  });
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'notes.sqlite');
  const backupDir = path.join(userDataDir, 'backups');
  const attachmentsDir = path.join(userDataDir, 'attachments');

  db = openDatabase(dbPath);
  const integrity = checkIntegrity(db);
  if (!integrity.ok) {
    console.error('SQLite integrity check failed:', integrity.details);
  }

  const notesRepo = createNotesRepo(db);
  const whiteboardsRepo = createWhiteboardsRepo(db);
  const foldersRepo = createFoldersRepo(db);
  const tagsRepo = createTagsRepo(db);
  const preferencesRepo = createPreferencesRepo(db);
  const backupsRepo = createBackupsRepo(db, backupDir);
  const syncRepo = createSyncRepo(db);
  const tokenStore = createTokenStore(userDataDir);
  const syncService = createSyncService({ syncRepo, notesRepo, tokenStore });
  const cryptoService = createCryptoService(db);

  seedInitialWelcomeNote(notesRepo, foldersRepo);

  windowManager = createWindowManager({
    preloadPath: path.join(__dirname, 'preload.cjs'),
    isDev,
    devUrl: process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173',
    prodHtmlPath: path.join(__dirname, '../dist/index.html'),
    preferencesRepo
  });

  registerIpcHandlers({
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
    cryptoService,
    attachmentsDir
  });

  windowManager.createMainWindow();

  // Schedule automatic backup every 6 hours if enabled
  autoBackupTimer = setInterval(() => {
    try {
      const prefs = preferencesRepo.getAll();
      if (prefs.autoBackupEnabled) {
        backupsRepo.createBackup('auto');
      }
    } catch (err) {
      console.error('Auto backup failed:', err);
    }
  }, 6 * 60 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      windowManager.createMainWindow();
    } else {
      windowManager.getWindow()?.show();
    }
  });
});

app.on('before-quit', () => {
  windowManager?.setQuitting(true);
  if (autoBackupTimer) clearInterval(autoBackupTimer);
  windowManager?.destroyTray();
});

app.on('will-quit', () => {
  if (db) {
    try {
      db.close();
    } catch {
      // ignore
    }
    db = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
