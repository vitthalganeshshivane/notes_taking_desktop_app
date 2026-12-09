import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

const EMPTY_DOC = JSON.stringify({
  type: 'doc',
  content: [{ type: 'paragraph' }]
});

function enqueueSync(db, entityType, entityId, operation, payload) {
  const account = db.prepare('SELECT user_id FROM account_state WHERE id = 1').get();
  if (!account || !account.user_id) return;

  const now = new Date().toISOString();
  db.prepare('DELETE FROM sync_queue WHERE entity_type = ? AND entity_id = ?').run(entityType, entityId);
  db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_id, operation, payload_json, idempotency_key, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(entityType, entityId, operation, JSON.stringify(payload), crypto.randomUUID(), now, now);
}

export function createNotesRepo(db) {
  return {
    list({ collection = 'all', folderId = null, tagId = null, search = '', sortBy = 'updated_at', sortOrder = 'desc' } = {}) {
      const allowedSort = new Set(['updated_at', 'created_at', 'title']);
      const safeSort = allowedSort.has(sortBy) ? sortBy : 'updated_at';
      const safeOrder = sortOrder === 'asc' ? 'ASC' : 'DESC';

      const conditions = [];
      const params = [];

      if (collection === 'trash') {
        conditions.push('n.deleted_at IS NOT NULL');
      } else {
        conditions.push('n.deleted_at IS NULL');
        if (collection === 'archived') {
          conditions.push('n.is_archived = 1');
        } else {
          conditions.push('n.is_archived = 0');
          if (collection === 'favorites') conditions.push('n.is_favorite = 1');
          if (collection === 'pinned') conditions.push('n.is_pinned = 1');
          if (collection === 'folder') {
            if (folderId === null) {
              conditions.push('n.folder_id IS NULL');
            } else {
              conditions.push('n.folder_id = ?');
              params.push(folderId);
            }
          }
          if (collection === 'tag' && tagId) {
            conditions.push('EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = n.id AND nt.tag_id = ?)');
            params.push(tagId);
          }
          if (collection === 'recent') {
            // Recent: last 14 days
            const cutoff = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
            conditions.push('n.updated_at >= ?');
            params.push(cutoff);
          }
        }
      }

      if (search && search.trim()) {
        const term = `%${search.trim()}%`;
        conditions.push('(n.title LIKE ? OR n.content_text LIKE ?)');
        params.push(term, term);
      }

      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const sql = `
        SELECT n.*,
          (SELECT json_group_array(json_object('id', t.id, 'name', t.name, 'color', t.color))
           FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
           WHERE nt.note_id = n.id AND t.deleted_at IS NULL) AS tags_json
        FROM notes n
        ${whereSql}
        ORDER BY n.is_pinned DESC, n.${safeSort} ${safeOrder}
      `;
      const rows = db.prepare(sql).all(...params);
      return rows.map((row) => ({
        ...row,
        is_pinned: Boolean(row.is_pinned),
        is_favorite: Boolean(row.is_favorite),
        is_archived: Boolean(row.is_archived),
        is_encrypted: Boolean(row.is_encrypted),
        is_conflict_copy: Boolean(row.is_conflict_copy),
        tags: row.tags_json ? JSON.parse(row.tags_json) : []
      }));
    },

    getById(id) {
      const row = db.prepare(`
        SELECT n.*,
          (SELECT json_group_array(json_object('id', t.id, 'name', t.name, 'color', t.color))
           FROM note_tags nt JOIN tags t ON t.id = nt.tag_id
           WHERE nt.note_id = n.id AND t.deleted_at IS NULL) AS tags_json
        FROM notes n WHERE n.id = ?
      `).get(id);
      if (!row) return null;
      return {
        ...row,
        is_pinned: Boolean(row.is_pinned),
        is_favorite: Boolean(row.is_favorite),
        is_archived: Boolean(row.is_archived),
        is_encrypted: Boolean(row.is_encrypted),
        is_conflict_copy: Boolean(row.is_conflict_copy),
        tags: row.tags_json ? JSON.parse(row.tags_json) : []
      };
    },

    getCounts() {
      const row = db.prepare(`
        SELECT
          SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 THEN 1 ELSE 0 END) AS all_count,
          SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 AND is_favorite = 1 THEN 1 ELSE 0 END) AS favorites_count,
          SUM(CASE WHEN deleted_at IS NULL AND is_archived = 0 AND is_pinned = 1 THEN 1 ELSE 0 END) AS pinned_count,
          SUM(CASE WHEN deleted_at IS NULL AND is_archived = 1 THEN 1 ELSE 0 END) AS archived_count,
          SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trash_count
        FROM notes
      `).get();
      return {
        all: row?.all_count || 0,
        favorites: row?.favorites_count || 0,
        pinned: row?.pinned_count || 0,
        archived: row?.archived_count || 0,
        trash: row?.trash_count || 0
      };
    },

    create({ title = '', contentJson = EMPTY_DOC, contentText = '', folderId = null, isPinned = false, isFavorite = false } = {}) {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      return runTransaction(db, () => {
        db.prepare(`
          INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, 0)
        `).run(id, title, contentJson, contentText, folderId, isPinned ? 1 : 0, isFavorite ? 1 : 0, now, now);

        const created = this.getById(id);
        enqueueSync(db, 'note', id, 'upsert', created);
        return created;
      });
    },

    update(id, patch) {
      return runTransaction(db, () => {
        const existing = this.getById(id);
        if (!existing) throw new Error(`Note not found: ${id}`);

        const now = new Date().toISOString();
        const nextTitle = patch.title !== undefined ? patch.title : existing.title;
        const nextJson = patch.contentJson !== undefined ? patch.contentJson : existing.content_json;
        const nextText = patch.contentText !== undefined ? patch.contentText : existing.content_text;
        const nextFolder = patch.folderId !== undefined ? patch.folderId : existing.folder_id;
        const nextPinned = patch.isPinned !== undefined ? (patch.isPinned ? 1 : 0) : (existing.is_pinned ? 1 : 0);
        const nextFav = patch.isFavorite !== undefined ? (patch.isFavorite ? 1 : 0) : (existing.is_favorite ? 1 : 0);
        const nextArch = patch.isArchived !== undefined ? (patch.isArchived ? 1 : 0) : (existing.is_archived ? 1 : 0);
        const nextEnc = patch.isEncrypted !== undefined ? (patch.isEncrypted ? 1 : 0) : (existing.is_encrypted ? 1 : 0);

        db.prepare(`
          UPDATE notes
          SET title = ?, content_json = ?, content_text = ?, folder_id = ?,
              is_pinned = ?, is_favorite = ?, is_archived = ?, is_encrypted = ?,
              updated_at = ?, local_revision = local_revision + 1
          WHERE id = ?
        `).run(nextTitle, nextJson, nextText, nextFolder, nextPinned, nextFav, nextArch, nextEnc, now, id);

        const updated = this.getById(id);
        enqueueSync(db, 'note', id, 'upsert', updated);
        return updated;
      });
    },

    softDelete(id) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('UPDATE notes SET deleted_at = ?, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, now, id);
        const updated = this.getById(id);
        if (updated) enqueueSync(db, 'note', id, 'upsert', updated);
        return updated;
      });
    },

    restore(id) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('UPDATE notes SET deleted_at = NULL, updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, id);
        const updated = this.getById(id);
        if (updated) enqueueSync(db, 'note', id, 'upsert', updated);
        return updated;
      });
    },

    permanentDelete(id) {
      return runTransaction(db, () => {
        const existing = this.getById(id);
        if (!existing) return false;
        const now = new Date().toISOString();
        db.prepare('DELETE FROM notes WHERE id = ?').run(id);
        db.prepare('INSERT INTO tombstones (entity_type, entity_id, deleted_at, synced) VALUES (?, ?, ?, 0)').run('note', id, now);
        enqueueSync(db, 'note', id, 'delete', { id, deletedAt: now, cloudRevision: existing.cloud_revision });
        return true;
      });
    },

    emptyTrash() {
      const trashed = db.prepare('SELECT id FROM notes WHERE deleted_at IS NOT NULL').all();
      for (const row of trashed) {
        this.permanentDelete(row.id);
      }
      return trashed.length;
    }
  };
}
