# Local & Cloud Database Schema

## 1. Local SQLite Schema (`node:sqlite`)

Journal mode: `WAL` (Write-Ahead Logging), Foreign Keys: `ON`.

### Tables

1. **`migrations`**: Tracks applied schema versions (`version INTEGER PRIMARY KEY`, `name TEXT`, `applied_at TEXT`).
2. **`folders`**:
   - `id TEXT PRIMARY KEY` (UUID v4)
   - `name TEXT NOT NULL`
   - `parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL`
   - `sort_order INTEGER NOT NULL DEFAULT 0`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `deleted_at TEXT`
   - `local_revision INTEGER NOT NULL DEFAULT 1`, `cloud_revision INTEGER NOT NULL DEFAULT 0`
3. **`notes`**:
   - `id TEXT PRIMARY KEY` (UUID v4)
   - `title TEXT NOT NULL DEFAULT ''`
   - `content_json TEXT NOT NULL` (Tiptap ProseMirror JSON string)
   - `content_text TEXT NOT NULL DEFAULT ''` (Plain text extract for fast search & snippets)
   - `folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL`
   - `is_pinned INTEGER NOT NULL DEFAULT 0`
   - `is_favorite INTEGER NOT NULL DEFAULT 0`
   - `is_archived INTEGER NOT NULL DEFAULT 0`
   - `is_conflict_copy INTEGER NOT NULL DEFAULT 0`
   - `conflict_of_id TEXT`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `deleted_at TEXT`
   - `local_revision INTEGER NOT NULL DEFAULT 1`, `cloud_revision INTEGER NOT NULL DEFAULT 0`
4. **`tags`**:
   - `id TEXT PRIMARY KEY`, `name TEXT NOT NULL UNIQUE`, `color TEXT NOT NULL DEFAULT '#007AFF'`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `deleted_at TEXT`
   - `local_revision INTEGER NOT NULL DEFAULT 1`, `cloud_revision INTEGER NOT NULL DEFAULT 0`
5. **`note_tags`**:
   - `note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE`
   - `tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE`
   - `created_at TEXT NOT NULL`
   - `PRIMARY KEY (note_id, tag_id)`
6. **`attachments`**:
   - `id TEXT PRIMARY KEY`, `note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE`
   - `filename TEXT NOT NULL`, `mime_type TEXT NOT NULL`, `size_bytes INTEGER NOT NULL`
   - `local_path TEXT NOT NULL`, `storage_key TEXT`, `sha256 TEXT NOT NULL`
   - `created_at TEXT NOT NULL`, `deleted_at TEXT`
7. **`preferences`**:
   - `key TEXT PRIMARY KEY`, `value_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`
8. **`account_state`**:
   - `id INTEGER PRIMARY KEY CHECK (id = 1)`
   - `user_id TEXT`, `email TEXT`, `display_name TEXT`, `server_url TEXT`
   - `last_sync_cursor INTEGER NOT NULL DEFAULT 0`, `last_sync_at TEXT`, `workspace_linked_at TEXT`
9. **`sync_queue`**:
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `entity_type TEXT NOT NULL` (`'note' | 'folder' | 'tag'`)
   - `entity_id TEXT NOT NULL`
   - `operation TEXT NOT NULL` (`'upsert' | 'delete'`)
   - `payload_json TEXT NOT NULL`
   - `idempotency_key TEXT NOT NULL UNIQUE`
   - `attempts INTEGER NOT NULL DEFAULT 0`, `last_error TEXT`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
10. **`tombstones`**:
    - `id INTEGER PRIMARY KEY AUTOINCREMENT`
    - `entity_type TEXT NOT NULL`, `entity_id TEXT NOT NULL`
    - `deleted_at TEXT NOT NULL`, `synced INTEGER NOT NULL DEFAULT 0`
11. **`backups`**:
    - `id TEXT PRIMARY KEY`, `filename TEXT NOT NULL`, `file_path TEXT NOT NULL`
    - `type TEXT NOT NULL` (`'manual' | 'auto' | 'pre-restore'`)
    - `size_bytes INTEGER NOT NULL`, `note_count INTEGER NOT NULL`
    - `sha256 TEXT NOT NULL`, `created_at TEXT NOT NULL`

### Indexes
- `idx_notes_folder ON notes(folder_id)`
- `idx_notes_updated ON notes(updated_at DESC)`
- `idx_notes_deleted ON notes(deleted_at)`
- `idx_folders_parent ON folders(parent_id)`
- `idx_sync_queue_entity ON sync_queue(entity_type, entity_id)`

---

## 2. Cloud MongoDB Atlas Collections (`backend/`)

1. **`users`**: `_id`, `email` (unique), `passwordHash`, `displayName`, `syncCursor` (monotonic integer), `createdAt`, `updatedAt`
2. **`refresh_tokens`**: `_id`, `userId`, `tokenHash` (unique), `expiresAt`, `revokedAt`, `createdAt`
3. **`notes`**: `_id` (client UUID), `userId`, `title`, `contentJson`, `contentText`, `folderId`, `tagIds`, `isPinned`, `isFavorite`, `isArchived`, `revision`, `syncSeq`, `deletedAt`, `createdAt`, `updatedAt`
4. **`folders`**: `_id`, `userId`, `name`, `parentId`, `sortOrder`, `revision`, `syncSeq`, `deletedAt`, `createdAt`, `updatedAt`
5. **`tags`**: `_id`, `userId`, `name`, `color`, `revision`, `syncSeq`, `deletedAt`, `createdAt`, `updatedAt`
6. **`idempotency_keys`**: `_id` (`userId:key`), `response`, `createdAt` (TTL index 24h)
7. **`attachments`**: `_id`, `userId`, `noteId`, `filename`, `mimeType`, `sizeBytes`, `sha256`, `storageKey`, `dataBase64` (capped <= 2MB for metadata/small assets adapter), `createdAt`, `deletedAt`
8. **`cloud_backups`**: `_id`, `userId`, `snapshotJson`, `noteCount`, `createdAt`
