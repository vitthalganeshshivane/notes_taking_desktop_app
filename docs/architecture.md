# System Architecture

## 1. High-Level Overview

The application is split into two independent JavaScript codebases:

1. **Desktop Application (`app/`):** Electron 45 + React 19 + Vite 8 + `node:sqlite` + Tiptap 3. Works 100% offline with local-first SQLite persistence, local backups, and optional cloud synchronization.
2. **Cloud Backend (`backend/`):** Express 5 + MongoDB Atlas (`mongodb` driver) + JWT authentication. Stateless HTTP API compatible with both Render (persistent Node server) and Vercel (serverless handler).

```
┌─────────────────────────────────────────────────────────────┐
│ Electron Main Process (Node 24+)                            │
│  ├── Window Manager & Tray & Native Menus                   │
│  ├── Zod-Validated IPC Handlers                             │
│  ├── Services: Notes, Folders, Tags, Backup, Sync, Auth     │
│  ├── Electron safeStorage (OS keychain/DPAPI token store)   │
│  └── Local SQLite (node:sqlite DatabaseSync)                │
└───────────────────────────▲─────────────────────────────────┘
                            │ contextBridge (sandbox: true)
┌───────────────────────────▼─────────────────────────────────┐
│ Electron Renderer Process (React 19 + Vite 8, no Node APIs) │
│  ├── Design Tokens (Liquid Glass / Sequoia Classic)         │
│  ├── Three-Pane Layout (Sidebar, Notes List, Canvas)        │
│  ├── Tiptap 3 Rich-Text Editor                              │
│  └── Zustand Stores + Motion Micro-interactions             │
└─────────────────────────────────────────────────────────────┘
                            │ HTTPS (Push/Pull Sync + Auth)
┌───────────────────────────▼─────────────────────────────────┐
│ Standalone Backend (backend/ - Express 5)                   │
│  ├── Auth Routes (JWT Access + Refresh Rotation)            │
│  ├── Sync Push / Pull (Cursor-based, Idempotent, Conflicts) │
│  ├── Attachment Metadata & Upload Adapter                   │
│  └── MongoDB Atlas                                          │
└─────────────────────────────────────────────────────────────┘
```

## 2. Electron Process Separation & Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Preload script (`app/electron/preload.cjs`) exposes a minimal, frozen `window.electronAPI` surface via `contextBridge.exposeInMainWorld`.
- All IPC payloads are validated in the main process using `zod` schemas from `app/src/shared/validation/`.
- External links (`http:`/`https:`) are intercepted via `setWindowOpenHandler` and opened only after protocol validation via `shell.openExternal`.
- Renderer never imports `fs`, `path`, `node:sqlite`, or `ipcRenderer`.

## 3. Data Flow & Local-First Guarantee

1. **Immediate Local Persistence:** Every note edit is debounced (350ms) and written to SQLite in a transaction that also updates `local_revision` and enqueues a `sync_queue` entry if cloud sync is active.
2. **Offline Resilience:** If the user is offline or not signed in, all features work identically. Pending changes accumulate in `sync_queue` with unique `idempotency_key` values.
3. **Optional Cloud Sync:** When signed in, the Sync Engine pushes queued changes and pulls remote changes since `last_sync_cursor`. Conflicts create an accessible conflict copy (`[Conflict] ...`) rather than silently overwriting user data.
