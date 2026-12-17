import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

export function createSyncRepo(db) {
  return {
    getAccountState() {
      return db.prepare('SELECT * FROM account_state WHERE id = 1').get() || null;
    },

    setAccountState({ userId, email, displayName, serverUrl }) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO account_state (id, user_id, email, display_name, server_url, last_sync_cursor, workspace_linked_at)
        VALUES (1, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(id) DO UPDATE SET
          user_id = excluded.user_id,
          email = excluded.email,
          display_name = excluded.display_name,
          server_url = excluded.server_url,
          workspace_linked_at = COALESCE(account_state.workspace_linked_at, excluded.workspace_linked_at)
      `).run(userId, email, displayName || '', serverUrl, now);
      return this.getAccountState();
    },

    clearAccountState() {
      db.prepare('DELETE FROM account_state WHERE id = 1').run();
      db.prepare('DELETE FROM sync_queue').run();
    },

    updateCursor(cursor) {
      const now = new Date().toISOString();
      db.prepare('UPDATE account_state SET last_sync_cursor = ?, last_sync_at = ? WHERE id = 1').run(cursor, now);
    },

    countPendingLocalRecords() {
      const notes = db.prepare('SELECT COUNT(*) AS c FROM notes WHERE cloud_revision = 0 AND deleted_at IS NULL').get().c;
      const folders = db.prepare('SELECT COUNT(*) AS c FROM folders WHERE cloud_revision = 0 AND deleted_at IS NULL').get().c;
      const whiteboards = db.prepare('SELECT COUNT(*) AS c FROM whiteboards WHERE cloud_revision = 0 AND deleted_at IS NULL').get().c;
      const queued = db.prepare('SELECT COUNT(*) AS c FROM sync_queue').get().c;
      return { unsyncedNotes: notes, unsyncedFolders: folders, unsyncedWhiteboards: whiteboards, queuedCount: queued };
    },

    enqueueAllUnsyncedLocalRecords() {
      const now = new Date().toISOString();
      return runTransaction(db, () => {
        const folders = db.prepare('SELECT * FROM folders WHERE cloud_revision = 0').all();
        const notes = db.prepare('SELECT * FROM notes WHERE cloud_revision = 0').all();
        const whiteboards = db.prepare('SELECT * FROM whiteboards WHERE cloud_revision = 0').all();

        const insertQueue = db.prepare(`
          INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at)
          VALUES (?, ?, 'upsert', ?, ?, ?, ?)
        `);

        let count = 0;
        for (const f of folders) {
          const already = db.prepare("SELECT 1 FROM sync_queue WHERE entity_type = 'folder' AND entity_id = ?").get(f.id);
          if (!already) {
            insertQueue.run('folder', f.id, JSON.stringify(f), crypto.randomUUID(), now, now);
            count++;
          }
        }
        for (const n of notes) {
          const already = db.prepare("SELECT 1 FROM sync_queue WHERE entity_type = 'note' AND entity_id = ?").get(n.id);
          if (!already) {
            insertQueue.run('note', n.id, JSON.stringify(n), crypto.randomUUID(), now, now);
            count++;
          }
        }
        for (const w of whiteboards) {
          const already = db.prepare("SELECT 1 FROM sync_queue WHERE entity_type = 'whiteboard' AND entity_id = ?").get(w.id);
          if (!already) {
            insertQueue.run('whiteboard', w.id, JSON.stringify(w), crypto.randomUUID(), now, now);
            count++;
          }
        }
        return count;
      });
    },

    getPendingQueue(limit = 50) {
      return db.prepare('SELECT * FROM sync_queue ORDER BY id ASC LIMIT ?').all(limit);
    },

    getLiveCloudRevision(entityType, entityId) {
      if (entityType === 'note') {
        return db.prepare('SELECT cloud_revision FROM notes WHERE id = ?').get(entityId)?.cloud_revision;
      }
      if (entityType === 'folder') {
        return db.prepare('SELECT cloud_revision FROM folders WHERE id = ?').get(entityId)?.cloud_revision;
      }
      if (entityType === 'whiteboard') {
        return db.prepare('SELECT cloud_revision FROM whiteboards WHERE id = ?').get(entityId)?.cloud_revision;
      }
      return undefined;
    },

    markQueueItemDone(queueId, entityType, entityId, newCloudRevision) {
      runTransaction(db, () => {
        db.prepare('DELETE FROM sync_queue WHERE id = ?').run(queueId);
        if (newCloudRevision !== undefined) {
          if (entityType === 'note') {
            db.prepare('UPDATE notes SET cloud_revision = ? WHERE id = ?').run(newCloudRevision, entityId);
          } else if (entityType === 'folder') {
            db.prepare('UPDATE folders SET cloud_revision = ? WHERE id = ?').run(newCloudRevision, entityId);
          } else if (entityType === 'whiteboard') {
            db.prepare('UPDATE whiteboards SET cloud_revision = ? WHERE id = ?').run(newCloudRevision, entityId);
          }
        }
      });
    },

    markQueueItemFailed(queueId, errorMessage) {
      db.prepare('UPDATE sync_queue SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?').run(
        errorMessage,
        new Date().toISOString(),
        queueId
      );
    },

    createConflictCopy(localNote, serverNote) {
      const conflictId = crypto.randomUUID();
      const now = new Date().toISOString();
      return runTransaction(db, () => {
        // 1. Preserve local edits as an accessible conflict copy
        db.prepare(`
          INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_conflict_copy, conflict_of_id, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 0)
        `).run(
          conflictId,
          `[Conflict] ${localNote.title || 'Untitled'}`,
          localNote.content_json,
          localNote.content_text || '',
          localNote.folder_id || null,
          localNote.is_pinned ? 1 : 0,
          localNote.is_favorite ? 1 : 0,
          0,
          localNote.id,
          localNote.created_at || now,
          now
        );

        // 2. Update the primary note with the server's latest state
        db.prepare(`
          UPDATE notes
          SET title = ?, content_json = ?, content_text = ?, folder_id = ?,
              is_pinned = ?, is_favorite = ?, is_archived = ?, deleted_at = ?,
              updated_at = ?, cloud_revision = ?, local_revision = local_revision + 1
          WHERE id = ?
        `).run(
          serverNote.title || '',
          serverNote.contentJson,
          serverNote.contentText || '',
          serverNote.folderId || null,
          serverNote.isPinned ? 1 : 0,
          serverNote.isFavorite ? 1 : 0,
          serverNote.isArchived ? 1 : 0,
          serverNote.deletedAt || null,
          serverNote.updatedAt || now,
          serverNote.revision,
          localNote.id
        );

        return conflictId;
      });
    },

    applyRemoteChange(change) {
      const { entityType, doc } = change;
      if (!doc || !doc._id) return;
      const now = new Date().toISOString();

      if (entityType === 'folder') {
        db.prepare(`
          INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            parent_id = excluded.parent_id,
            sort_order = excluded.sort_order,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at,
            cloud_revision = excluded.cloud_revision
        `).run(
          String(doc._id),
          String(doc.name ?? 'Untitled Folder'),
          doc.parentId ?? null,
          Number(doc.sortOrder ?? 0),
          String(doc.createdAt ?? now),
          String(doc.updatedAt ?? now),
          doc.deletedAt ?? null,
          Number(doc.revision ?? 1)
        );
      } else if (entityType === 'note') {
        db.prepare(`
          INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            content_json = excluded.content_json,
            content_text = excluded.content_text,
            folder_id = excluded.folder_id,
            is_pinned = excluded.is_pinned,
            is_favorite = excluded.is_favorite,
            is_archived = excluded.is_archived,
            is_encrypted = excluded.is_encrypted,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at,
            cloud_revision = excluded.cloud_revision
        `).run(
          String(doc._id),
          String(doc.title ?? ''),
          String(doc.contentJson ?? '{"type":"doc","content":[{"type":"paragraph"}]}'),
          String(doc.contentText ?? ''),
          doc.folderId ?? null,
          doc.isPinned ? 1 : 0,
          doc.isFavorite ? 1 : 0,
          doc.isArchived ? 1 : 0,
          doc.isEncrypted ? 1 : 0,
          String(doc.createdAt ?? now),
          String(doc.updatedAt ?? now),
          doc.deletedAt ?? null,
          Number(doc.revision ?? 1)
        );
      } else if (entityType === 'whiteboard') {
        db.prepare(`
          INSERT INTO whiteboards (id, title, scene_json, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            scene_json = excluded.scene_json,
            is_pinned = excluded.is_pinned,
            is_favorite = excluded.is_favorite,
            is_encrypted = excluded.is_encrypted,
            updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at,
            cloud_revision = excluded.cloud_revision
        `).run(
          String(doc._id),
          String(doc.title ?? 'Untitled Whiteboard'),
          String(doc.sceneJson ?? '{"elements":[],"appState":{},"files":{}}'),
          doc.isPinned ? 1 : 0,
          doc.isFavorite ? 1 : 0,
          doc.isEncrypted ? 1 : 0,
          String(doc.createdAt ?? now),
          String(doc.updatedAt ?? now),
          doc.deletedAt ?? null,
          Number(doc.revision ?? 1)
        );
      }
    },

    getConflicts() {
      return db.prepare(`
        SELECT c.*, p.title AS primary_title, p.content_text AS primary_text, p.updated_at AS primary_updated_at
        FROM notes c
        LEFT JOIN notes p ON p.id = c.conflict_of_id
        WHERE c.is_conflict_copy = 1 AND c.deleted_at IS NULL
        ORDER BY c.updated_at DESC
      `).all();
    }
  };
}
