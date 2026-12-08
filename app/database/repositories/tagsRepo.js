import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

export function createTagsRepo(db) {
  return {
    list() {
      return db.prepare(`
        SELECT t.*,
          (SELECT COUNT(*) FROM note_tags nt JOIN notes n ON n.id = nt.note_id WHERE nt.tag_id = t.id AND n.deleted_at IS NULL) AS note_count
        FROM tags t
        WHERE t.deleted_at IS NULL
        ORDER BY t.name ASC
      `).all();
    },

    create({ name, color = '#007AFF' }) {
      const existing = db.prepare('SELECT * FROM tags WHERE LOWER(name) = LOWER(?)').get(name.trim());
      const now = new Date().toISOString();
      if (existing) {
        if (existing.deleted_at) {
          db.prepare('UPDATE tags SET deleted_at = NULL, color = ?, updated_at = ? WHERE id = ?').run(color, now, existing.id);
          return db.prepare('SELECT * FROM tags WHERE id = ?').get(existing.id);
        }
        return existing;
      }
      const id = crypto.randomUUID();
      db.prepare(`
        INSERT INTO tags (id, name, color, created_at, updated_at, local_revision, cloud_revision)
        VALUES (?, ?, ?, ?, ?, 1, 0)
      `).run(id, name.trim(), color, now, now);
      return db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
    },

    delete(id) {
      const now = new Date().toISOString();
      db.prepare('UPDATE tags SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
      db.prepare('DELETE FROM note_tags WHERE tag_id = ?').run(id);
      return true;
    },

    setForNote(noteId, tagIds) {
      return runTransaction(db, () => {
        const now = new Date().toISOString();
        db.prepare('DELETE FROM note_tags WHERE note_id = ?').run(noteId);
        const stmt = db.prepare('INSERT OR IGNORE INTO note_tags (note_id, tag_id, created_at) VALUES (?, ?, ?)');
        for (const tagId of tagIds) {
          stmt.run(noteId, tagId, now);
        }
        db.prepare('UPDATE notes SET updated_at = ?, local_revision = local_revision + 1 WHERE id = ?').run(now, noteId);
        return db.prepare(`
          SELECT t.* FROM tags t
          JOIN note_tags nt ON nt.tag_id = t.id
          WHERE nt.note_id = ? AND t.deleted_at IS NULL
        `).all(noteId);
      });
    }
  };
}
