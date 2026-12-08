# Security Architecture

## 1. Electron Security Controls

- **`contextIsolation: true`**: Isolates preload and renderer JavaScript contexts.
- **`nodeIntegration: false`**: Renderer has zero direct access to Node.js APIs.
- **`sandbox: true`**: Chromium OS-level renderer sandbox enabled.
- **Strict Content Security Policy (CSP):**
  - Production: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: file:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*;`
  - Development: Allows Vite dev server on `localhost:5173`.
- **Validated IPC:** Every `ipcMain.handle` validates arguments with `zod` before touching SQLite or filesystem.
- **Navigation Lock:** `will-navigate` prevents arbitrary URL navigation; `setWindowOpenHandler` validates `https:`/`http:` URLs and opens them in the OS browser via `shell.openExternal`.

## 2. Credential & Token Storage

- **Electron `safeStorage`:** Refresh tokens and access tokens are encrypted using OS-native keychains (Windows DPAPI, macOS Keychain, Linux libsecret) via `safeStorage.encryptString` before being stored in `app.getPath('userData')`.
- **Fallback:** If `safeStorage.isEncryptionAvailable()` returns `false` (e.g., headless Linux without keyring), the app explicitly warns and stores session state only in memory for that session.

## 3. Backend Security (`backend/`)

- **Password Hashing:** `bcryptjs` (pure JS, cost factor 12).
- **JWT Auth:** Short-lived access tokens (15m) + rotating refresh tokens (30d) stored as SHA-256 hashes in MongoDB `refresh_tokens`.
- **Rate Limiting:** `express-rate-limit` on `/api/auth/*` and `/api/sync/*`.
- **HTTP Headers:** `helmet` enabled.
- **Validation:** All request bodies and query parameters validated with `zod`.
- **Logging:** Structured logs redact `password`, `token`, `authorization`, and note body contents.

## 4. Encryption Boundaries (Honest Disclosure)

- **In Transit:** HTTPS/TLS between Electron main process and cloud backend.
- **At Rest (Local):** OS filesystem permissions; session tokens encrypted via `safeStorage`. SQLite database file is unencrypted unless full-disk encryption (BitLocker/FileVault) is enabled by the OS.
- **At Rest (Cloud):** MongoDB Atlas provider-managed encryption at rest.
- **End-to-End Encryption (E2EE):** Not implemented in v1.0.0; documented as a future enhancement rather than claimed.
