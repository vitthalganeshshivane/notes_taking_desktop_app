# Testing Strategy & Verification

## 1. Unit & Integration Tests (Vitest)
- **Desktop Database & Repositories (`app/tests/database.test.js`):**
  - SQLite WAL & integrity check (`PRAGMA integrity_check`).
  - Migration runner.
  - Notes CRUD, pinning, soft delete, restore, permanent delete, tombstones.
  - Nested folders and safe note preservation on folder delete.
  - Tag creation and note-tag filtering.
  - Backup creation, SHA-256 checksum validation, and restore with pre-restore safety backup.
  - Preference persistence (`designLanguage`, `appearance`).
- **Synchronization Engine (`app/tests/sync.test.js`):**
  - First-time signup preserving existing local notes and uploading without duplicates.
  - Conflict detection creating `[Conflict]` copy without discarding local or remote content.
- **Standalone Backend (`backend/tests/backend.test.js`):**
  - `/health` endpoint.
  - Signup, login, refresh, logout.
  - Idempotent `/api/sync/push`, conflict detection on stale `cloud_revision`, incremental `/api/sync/pull`.
  - Account deletion.

## 2. Desktop UI & Visual QA (Playwright)
- Launches the Electron/Vite renderer and captures screenshots across:
  - `1440x900`, `1280x800`, `1920x1080`
  - `Liquid Glass Light`, `Liquid Glass Dark`, `Sequoia Light`, `Sequoia Dark`
- Verifies theme switching, note creation, Tiptap rich-text editing, and layout proportions.
