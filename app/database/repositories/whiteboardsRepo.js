import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

const EMPTY_SCENE = JSON.stringify({
  elements: [],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {}
});

function enqueueSync(db, whiteboardId, operation, payload) {
  const account = db.prepare('SELECT user_id FROM account_state WHERE id = 1').get();
  if (!account || !account.user_id) return;

  const now = new Date().toISOString();
  db.prepare("DELETE FROM sync_queue WHERE entity_type = 'whiteboard' AND entity_id = ?").run(whiteboardId);
  db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at)
    VALUES ('whiteboard', ?, ?, ?, ?, ?, ?)
  `).run(whiteboardId, operation, JSON.stringify(payload), crypto.randomUUID(), now, now);
}

export function createWhiteboardsRepo(db) {
  return {
    list({ search = '', includeDeleted = false } = {}) {
      const conditions = [includeDeleted ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
      const params = [];

      if (search && search.trim()) {
        conditions.push('title LIKE ?');
        params.push(`%${search.trim()}%`);
      }

      const sql = `
        SELECT id, title, is_pinned, is_favorite, is_encrypted, created_at, updated_at, deleted_at, local_revision, cloud_revision
        FROM whiteboards
        WHERE ${conditions.join(' AND ')}
        ORDER BY is_pinned DESC, updated_at DESC
      `;
      return db.prepare(sql).all(...params).map((row) => ({
        ...row,
        is_pinned: Boolean(row.is_pinned),
        is_favorite: Boolean(row.is_favorite),
        is_encrypted: Boolean(row.is_encrypted)
      }));
    },

    getById(id) {
      const row = db.prepare('SELECT * FROM whiteboards WHERE id = ?').get(id);
      if (!row) return null;
      return {
        ...row,
        is_pinned: Boolean(row.is_pinned),
        is_favorite: Boolean(row.is_favorite),
        is_encrypted: Boolean(row.is_encrypted)
      };
    },

    create({ title = 'Untitled Whiteboard', sceneJson = EMPTY_SCENE, isPinned = false, isFavorite = false } = {}) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      return runTransaction(db, () => {
        db.prepare(`
          INSERT INTO whiteboards (id, title, scene_json, is_pinned, is_favorite, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0)
        `).run(id, title, sceneJson, isPinned ? 1 : 0, isFavorite ? 1 : 0, now, now);
        const created = this.getById(id);
        enqueueSync(db, id, 'upsert', created);
        return created;
      });
    },

    update(id, patch) {
      return runTransaction(db, () => {
        const existing = this.getById(id);
        if (!existing) throw new Error(`Whiteboard not found: ${id}`);

        const now = new Date().toISOString();
        const nextTitle = patch.title !== undefined ? patch.title : existing.title;
        const nextScene = patch.sceneJson !== undefined ? patch.sceneJson : existing.scene_json;
        const nextPinned = patch.isPinned !== undefined ? (patch.isPinned ? 1 : 0) : (existing.is_pinned ? 1 : 0);
        const nextFav = patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : (existing.is_favorite ? 1 : 0);
        const nextEnc = patch.isEncrypted !== undefined ? (patch.isEncrypted ? 1 : 0) : (existing.is_encrypted ? 1 : 0);

        db.prepare(`
          UPDATE whiteboards
          SET title = ?, scene_json = ?, is_pinned = ?, is_favorite = ?, is_encrypted = ?,
              updated_at = ?, local_revision = local_revision + 1
          WHERE id = ?
        `).run(nextTitle, nextScene, nextPinned, nextFav, nextEnc, now, id);

        const updated = this.getById(id);
        enqueueSync(db, id, 'upsert', updated);
        return updated;
      });
    },

    softDelete(id) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('UPDATE whiteboards SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, now, id);
        const updated = this.getById(id);
        if (updated) enqueueSync(db, id, 'upsert', updated);
        return updated;
      });
    },

    restore(id) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('UPDATE whiteboards SET deleted_at = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, id);
        const updated = this.getById(id);
        if (updated) enqueueSync(db, id, 'upsert', updated);
        return updated;
      });
    },

    permanentDelete(id) {
      return runTransaction(db, () => {
        const existing = this.getById(id);
        if (!existing) return false;
        const now = new Date().toISOString();
        db.prepare('DELETE FROM whiteboards WHERE id = ?').run(id);
        db.prepare("INSERT INTO tombstones (entity_type, entity_id, deleted_at, synced) VALUES ('whiteboard', ?, ?, 0)").run(id, now);
        enqueueSync(db, id, 'delete', { id, deletedAt: now, cloudRevision: existing.cloud_revision });
        return true;
      });
    }
  };
}
