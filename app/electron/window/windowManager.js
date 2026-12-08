import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { app, BrowserWindow, Menu, Tray, shell, nativeImage } = createRequire(import.meta.url)('electron');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ICON_PATH = path.resolve(__dirname, '../../assets/icon.png');

function loadWindowBounds(stateFile) {
  try {
    if (fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (parsed.width >= 800 && parsed.height >= 560) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt window state
  }
  return { width: 1280, height: 800 };
}

function saveWindowBounds(stateFile, win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? loadWindowBounds(stateFile) : win.getBounds();
    fs.writeFileSync(stateFile, JSON.stringify({ ...bounds, isMaximized }, null, 2));
  } catch {
    // ignore
  }
}

export function createWindowManager({ preloadPath, isDev, devUrl, prodHtmlPath, preferencesRepo }) {
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  let mainWindow = null;
  let tray = null;
  let isQuitting = false;

  function sendMenuCommand(command) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:menuCommand', command);
    }
  }

  function buildAppMenu() {
    const isMac = process.platform === 'darwin';
    const template = [
      ...(isMac ? [{ role: 'appMenu' }] : []),
      {
        label: 'File',
        submenu: [
          { label: 'New Note', accelerator: 'CmdOrCtrl+N', click: () => sendMenuCommand('new-note') },
          { label: 'New Folder', accelerator: 'CmdOrCtrl+Shift+N', click: () => sendMenuCommand('new-folder') },
          { type: 'separator' },
          { label: 'Import Markdown...', click: () => sendMenuCommand('import-markdown') },
          { label: 'Export Note as Markdown...', click: () => sendMenuCommand('export-markdown') },
          { type: 'separator' },
          { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: () => sendMenuCommand('open-settings') },
          { type: 'separator' },
          isMac ? { role: 'close' } : { role: 'quit' }
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          { type: 'separator' },
          { label: 'Find in Note', accelerator: 'CmdOrCtrl+F', click: () => sendMenuCommand('find-in-note') },
          { label: 'Search All Notes', accelerator: 'CmdOrCtrl+Shift+F', click: () => sendMenuCommand('focus-search') }
        ]
      },
      {
        label: 'View',
        submenu: [
          { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+\\', click: () => sendMenuCommand('toggle-sidebar') },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(isDev ? [{ role: 'toggleDevTools' }] : [])
        ]
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }]
      }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function createTray() {
    if (tray) return;
    let icon;
    if (fs.existsSync(APP_ICON_PATH)) {
      icon = nativeImage.createFromPath(APP_ICON_PATH).resize({ width: 16, height: 16 });
    } else {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="2" y="1" width="12" height="14" rx="2" fill="#007AFF"/><rect x="4" y="4" width="8" height="1.5" rx="0.75" fill="#fff"/><rect x="4" y="7" width="8" height="1.5" rx="0.75" fill="#fff"/><rect x="4" y="10" width="5" height="1.5" rx="0.75" fill="#fff"/></svg>`;
      icon = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
    }
    tray = new Tray(icon);
    tray.setToolTip('Notes');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Show Notes',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.focus();
            }
          }
        },
        { label: 'New Note', click: () => { mainWindow?.show(); sendMenuCommand('new-note'); } },
        { type: 'separator' },
        {
          label: 'Quit Notes',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ])
    );
    tray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  }

  function createMainWindow() {
    const saved = loadWindowBounds(stateFile);
    const isMac = process.platform === 'darwin';

    mainWindow = new BrowserWindow({
      width: saved.width,
      height: saved.height,
      x: saved.x,
      y: saved.y,
      minWidth: 860,
      minHeight: 560,
      frame: isMac ? true : false,
      titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
      trafficLightPosition: isMac ? { x: 14, y: 14 } : undefined,
      backgroundColor: '#1c1c1e',
      icon: fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined,
      show: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    });

    if (saved.isMaximized) {
      mainWindow.maximize();
    }

    mainWindow.once('ready-to-show', () => {
      mainWindow.show();
    });

    mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximizedChanged', true));
    mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximizedChanged', false));
    mainWindow.on('resize', () => saveWindowBounds(stateFile, mainWindow));
    mainWindow.on('move', () => saveWindowBounds(stateFile, mainWindow));

    mainWindow.on('close', (e) => {
      saveWindowBounds(stateFile, mainWindow);
      if (isQuitting) return;
      try {
        const prefs = preferencesRepo.getAll();
        if (prefs.minimizeToTray && process.platform !== 'darwin') {
          e.preventDefault();
          mainWindow.hide();
        }
      } catch {
        // Allow close if database is already closing
      }
    });

    // Strict navigation and external link security
    mainWindow.webContents.on('will-navigate', (event, url) => {
      const allowedPrefix = isDev ? devUrl : 'file://';
      if (!url.startsWith(allowedPrefix)) {
        event.preventDefault();
      }
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    if (isDev) {
      mainWindow.loadURL(devUrl);
    } else {
      mainWindow.loadFile(prodHtmlPath);
    }

    buildAppMenu();
    createTray();
    return mainWindow;
  }

  return {
    createMainWindow,
    getWindow: () => mainWindow,
    setQuitting: (val) => {
      isQuitting = val;
    },
    destroyTray: () => {
      if (tray) {
        tray.destroy();
        tray = null;
      }
    }
  };
}
