# Synchronization Protocol

## 1. Design Goals

- **Local-First:** The app works 100% offline. Cloud sync is strictly optional.
- **Incremental:** Only changed records since `last_sync_cursor` are pushed or pulled.
- **Idempotent:** Every queued mutation carries a UUID `idempotency_key` so retries never duplicate notes or folders.
- **Conflict-Safe:** Concurrent offline edits never silently overwrite each other.

## 2. Sync Flow (HTTP Push / Pull)

1. **First-Time Account Link (Existing Local Workspace):**
   - When a user signs up or logs in on a device with existing local notes/folders/tags, the client counts all unsynced local records and displays a confirmation/progress summary.
   - All existing local records remain intact locally and are enqueued in `sync_queue` with `cloud_revision = 0`.
   - The client pushes them to `/api/sync/push` in batches.
2. **Push (`POST /api/sync/push`):**
   - Sends pending items from `sync_queue` (`notes`, `folders`, `tags`) with `idempotency_key`, `baseRevision` (`cloud_revision`), and full entity payload.
   - Server checks `idempotency_keys` collection first; if already processed, returns the cached response.
   - For each item, server compares `baseRevision` with the current MongoDB document `revision`:
     - If `baseRevision === serverDoc.revision` (or new record): updates server doc, increments `revision`, assigns monotonic `syncSeq`, returns `accepted`.
     - If `baseRevision < serverDoc.revision`: returns `conflict` with the server's current document.
3. **Pull (`GET /api/sync/pull?cursor=<n>&limit=100`):**
   - Fetches all `notes`, `folders`, `tags` with `syncSeq > cursor`.
   - Returns `{ changes, nextCursor, hasMore }`.
   - Client applies remote changes in a SQLite transaction and updates `account_state.last_sync_cursor`.

## 3. Conflict Resolution Strategy

When a push conflict occurs:
1. The local version is preserved as a **conflict copy** (`is_conflict_copy = 1`, `conflict_of_id = originalNote.id`, title prefixed with `[Conflict] `), and given a new UUID so it syncs cleanly as a distinct note.
2. The original note ID is updated with the server's latest revision.
3. The UI surfaces a clear conflict banner/indicator so the user can compare both versions side-by-side and choose which to keep or merge.
4. No user content is ever silently discarded.
