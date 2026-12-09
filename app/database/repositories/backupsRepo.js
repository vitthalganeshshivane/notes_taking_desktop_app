import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { runTransaction } from '../db.js';

const MAX_AUTO_BACKUPS = 10;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function createBackupsRepo(db, backupDir) {
  fs.mkdirSync(backupDir, { recursive: true });

  return {
    list() {
      return db.prepare('SELECT * FROM backups ORDER BY created_at DESC').all();
    },

    createBackup(type = 'manual') {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const stamp = now.replace(/[:.]/g, '-');
      const filename = `notes-backup-${type}-${stamp}.json`;
      const filePath = path.join(backupDir, filename);

      const snapshot = {
        formatVersion: 1,
        createdAt: now,
        type,
        folders: db.prepare('SELECT * FROM folders').all(),
        notes: db.prepare('SELECT * FROM notes').all(),
        whiteboards: db.prepare('SELECT * FROM whiteboards').all(),
        tags: db.prepare('SELECT * FROM tags').all(),
        noteTags: db.prepare('SELECT * FROM note_tags').all(),
        preferences: db.prepare('SELECT * FROM preferences').all()
      };

      const jsonStr = JSON.stringify(snapshot, null, 2);
      fs.writeFileSync(filePath, jsonStr, 'utf8');
      const stats = fs.statSync(filePath);
      const sha256 = sha256File(filePath);
      const noteCount = snapshot.notes.filter((n) => !n.deleted_at).length;

      db.prepare(`
        INSERT INTO backups (id, filename, file_path, type, size_bytes, note_count, sha256, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, filename, filePath, type, stats.size, noteCount, sha256, now);

      if (type === 'auto') {
        this.rotateAutoBackups();
      }

      return db.prepare('SELECT * FROM backups WHERE id = ?').get(id);
    },

    rotateAutoBackups() {
      const autoBackups = db.prepare("SELECT * FROM backups WHERE type = 'auto' ORDER BY created_at DESC").all();
      if (autoBackups.length <= MAX_AUTO_BACKUPS) return;
      const toDelete = autoBackups.slice(MAX_AUTO_BACKUPS);
      for (const b of toDelete) {
        if (fs.existsSync(b.file_path)) {
          try { fs.unlinkSync(b.file_path); } catch { /* ignore */ }
        }
        db.prepare('DELETE FROM backups WHERE id = ?').run(b.id);
      }
    },

    validateBackup(backupId) {
      const record = db.prepare('SELECT * FROM backups WHERE id = ?').get(backupId);
      if (!record) return { valid: false, reason: 'Backup record not found' };
      if (!fs.existsSync(record.file_path)) return { valid: false, reason: 'Backup file missing from disk' };
      const actualHash = sha256File(record.file_path);
      if (actualHash !== record.sha256) return { valid: false, reason: 'SHA-256 checksum mismatch' };
      try {
        const parsed = JSON.parse(fs.readFileSync(record.file_path, 'utf8'));
        if (!Array.isArray(parsed.notes) || !Array.isArray(parsed.folders)) {
          return { valid: false, reason: 'Invalid snapshot structure' };
        }
        return { valid: true, snapshot: parsed, record };
      } catch (err) {
        return { valid: false, reason: `Corrupt JSON: ${err.message}` };
      }
    },

    restoreBackup(backupId) {
      const validation = this.validateBackup(backupId);
      if (!validation.valid) {
        throw new Error(`Backup validation failed: ${validation.reason}`);
      }

      // Always create a pre-restore safety backup first so no data is ever lost
      const safetyBackup = this.createBackup('pre-restore');
      const { snapshot } = validation;

      runTransaction(db, () => {
        db.prepare('DELETE FROM note_tags').run();
        db.prepare('DELETE FROM notes').run();
        db.prepare('DELETE FROM whiteboards').run();
        db.prepare('DELETE FROM folders').run();
        db.prepare('DELETE FROM tags').run();

        const insertFolder = db.prepare(`
          INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const f of snapshot.folders) {
          insertFolder.run(f.id, f.name, f.parent_id, f.sort_order || 0, f.created_at, f.updated_at, f.deleted_at || null, f.local_revision || 1, f.cloud_revision || 0);
        }

        const insertNote = db.prepare(`
          INSERT INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, is_conflict_copy, conflict_of_id, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const n of snapshot.notes) {
          insertNote.run(
            n.id, n.title || '', n.content_json, n.content_text || '', n.folder_id || null,
            n.is_pinned ? 1 : 0, n.is_favorite ? 1 : 0, n.is_archived ? 1 : 0,
            n.is_conflict_copy ? 1 : 0, n.conflict_of_id || null,
            n.created_at, n.updated_at, n.deleted_at || null,
            n.local_revision || 1, n.cloud_revision || 0
          );
        }

        const insertTag = db.prepare(`
          INSERT INTO tags (id, name, color, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const t of (snapshot.tags || [])) {
          insertTag.run(t.id, t.name, t.color || '#007AFF', t.created_at, t.updated_at, t.deleted_at || null, t.local_revision || 1, t.cloud_revision || 0);
        }

        const insertNoteTag = db.prepare('INSERT OR IGNORE INTO note_tags (note_id, tag_id, created_at) VALUES (?, ?, ?)');
        for (const nt of (snapshot.noteTags || [])) {
          insertNoteTag.run(nt.note_id, nt.tag_id, nt.created_at || new Date().toISOString());
        }

        const insertWhiteboard = db.prepare(`
          INSERT INTO whiteboards (id, title, scene_json, is_pinned, is_favorite, created_at, updated_at, deleted_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const w of (snapshot.whiteboards || [])) {
          insertWhiteboard.run(
            w.id, w.title || '', w.scene_json, w.is_pinned ? 1 : 0, w.is_favorite ? 1 : 0,
            w.created_at, w.updated_at, w.deleted_at || null, w.local_revision || 1, w.cloud_revision || 0
          );
        }
      });

      return { restored: true, safetyBackupId: safetyBackup.id, noteCount: snapshot.notes.length };
    },

    exportWorkspaceToFile(destPath) {
      const snapshot = {
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        folders: db.prepare('SELECT * FROM folders WHERE deleted_at IS NULL').all(),
        notes: db.prepare('SELECT * FROM notes WHERE deleted_at IS NULL').all(),
        tags: db.prepare('SELECT * FROM tags WHERE deleted_at IS NULL').all(),
        noteTags: db.prepare('SELECT * FROM note_tags').all()
      };
      fs.writeFileSync(destPath, JSON.stringify(snapshot, null, 2), 'utf8');
      return { path: destPath, noteCount: snapshot.notes.length };
    },

    importWorkspaceFromFile(srcPath) {
      const parsed = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
      if (!Array.isArray(parsed.notes) || !Array.isArray(parsed.folders)) {
        throw new Error('Invalid workspace export file');
      }
      const safetyBackup = this.createBackup('pre-restore');
      let importedNotes = 0;

      runTransaction(db, () => {
        const upsertFolder = db.prepare(`
          INSERT OR IGNORE INTO folders (id, name, parent_id, sort_order, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, 1, 0)
        `);
        for (const f of parsed.folders) {
          upsertFolder.run(f.id, f.name, f.parent_id || null, f.sort_order || 0, f.created_at, f.updated_at);
        }

        const insertNote = db.prepare(`
          INSERT OR IGNORE INTO notes (id, title, content_json, content_text, folder_id, is_pinned, is_favorite, is_archived, created_at, updated_at, local_revision, cloud_revision)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
        `);
        for (const n of parsed.notes) {
          const res = insertNote.run(
            n.id, n.title || '', n.content_json, n.content_text || '', n.folder_id || null,
            n.is_pinned ? 1 : 0, n.is_favorite ? 1 : 0, n.is_archived ? 1 : 0,
            n.created_at, n.updated_at
          );
          if (res.changes > 0) importedNotes++;
        }
      });

      return { importedNotes, safetyBackupId: safetyBackup.id };
    }
  };
}
