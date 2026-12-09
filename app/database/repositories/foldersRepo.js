import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

function enqueueFolderSync(db, folderId, operation, payload) {
  const account = db.prepare('SELECT user_id FROM account_state WHERE id = 1').get();
  if (!account || !account.user_id) return;
  const now = new Date().toISOString();
  db.prepare("DELETE FROM sync_queue WHERE entity_type = 'folder' AND entity_id = ?").run(folderId);
  db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at)
    VALUES ('folder', ?, ?, ?, ?, ?, ?)
  `).run(folderId, operation, JSON.stringify(payload), crypto.randomUUID(), now, now);
}

export function createFoldersRepo(db) {
  return {
    list() {
      return db.prepare(`
        SELECT f.*,
          (SELECT COUNT(*) FROM notes n WHERE n.folder_id = f.id AND n.deleted_at IS NULL AND n.is_archived = 0) AS note_count
        FROM folders f
        WHERE f.deleted_at IS NULL
        ORDER BY f.sort_order ASC, f.name ASC
      `).all();
    },

    getById(id) {
      return db.prepare('SELECT * FROM folders WHERE id = ?').get(id) || null;
    },

    create({ name, parentId = null }) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      return runTransaction(db, () => {
        db.prepare(`
          INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, 0, ?, ?, 1, 0)
        `).run(id, name.trim(), parentId, now, now);
        const created = this.getById(id);
        enqueueFolderSync(db, id, 'upsert', created);
        return created;
      });
    },

    rename(id, name) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare(`
          UPDATE folders SET name = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?
        `).run(name.trim(), now, id);
        const updated = this.getById(id);
        if (updated) enqueueFolderSync(db, id, 'upsert', updated);
        return updated;
      });
    },

    move(id, parentId) {
      if (id === parentId) throw new Error('Cannot move folder into itself');
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare(`
          UPDATE folders SET parent_id = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?
        `).run(parentId, now, id);
        const updated = this.getById(id);
        if (updated) enqueueFolderSync(db, id, 'upsert', updated);
        return updated;
      });
    },

    delete(id) {
      return runTransaction(db, () => {
        const existing = this.getById(id);
        if (!existing) return false;
        const now = new Date().toISOString();
        // Move child notes to root (All Notes) safely instead of deleting user notes
        db.prepare('UPDATE notes SET folder_id = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE folder_id = ?').run(now, id);
        db.prepare('UPDATE folders SET parent_id = ?, updated_at = ?, local_revision = local_revision + 1 WHERE parent_id = ?').run(existing.parent_id, now, id);
        db.prepare('UPDATE folders SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, now, id);
        db.prepare('INSERT INTO tombstones (entity_type, entity_id, deleted_at, synced) VALUES (?, ?, ?, 0)').run('folder', id, now);
        enqueueFolderSync(db, id, 'delete', { id, deletedAt: now, cloudRevision: existing.cloud_revision });
        return true;
      });
    }
  };
}
