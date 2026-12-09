import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, checkIntegrity } from '../database/db.js';
import { createNotesRepo } from '../database/repositories/notesRepo.js';
import { createFoldersRepo } from '../database/repositories/foldersRepo.js';
import { createTagsRepo } from '../database/repositories/tagsRepo.js';
import { createBackupsRepo } from '../database/repositories/backupsRepo.js';
import { createPreferencesRepo } from '../database/repositories/preferencesRepo.js';
import { createWhiteboardsRepo } from '../database/repositories/whiteboardsRepo.js';

describe('Local SQLite Database & Repositories', () => {
  let tmpDir;
  let db;
  let notesRepo;
  let foldersRepo;
  let tagsRepo;
  let backupsRepo;
  let prefsRepo;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-db-test-'));
    db = openDatabase(path.join(tmpDir, 'test.sqlite'));
    notesRepo = createNotesRepo(db);
    foldersRepo = createFoldersRepo(db);
    tagsRepo = createTagsRepo(db);
    backupsRepo = createBackupsRepo(db, path.join(tmpDir, 'backups'));
    prefsRepo = createPreferencesRepo(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('passes SQLite integrity check and runs migrations', () => {
    const integrity = checkIntegrity(db);
    assert.equal(integrity.ok, true);
    const migrations = db.prepare('SELECT * FROM migrations').all();
    assert.ok(migrations.length >= 1);
  });

  it('creates, updates, pins, soft-deletes, restores, and permanently deletes notes', () => {
    const note = notesRepo.create({
      title: 'Meeting Notes',
      contentJson: JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quarterly review' }] }]
      }),
      contentText: 'Quarterly review'
    });
    assert.ok(note.id);
    assert.equal(note.local_revision, 1);

    const updated = notesRepo.update(note.id, { title: 'Updated Meeting', isPinned: true });
    assert.equal(updated.title, 'Updated Meeting');
    assert.equal(updated.is_pinned, true);
    assert.equal(updated.local_revision, 2);

    const searched = notesRepo.list({ collection: 'all', search: 'Quarterly' });
    assert.equal(searched.length, 1);

    notesRepo.softDelete(note.id);
    assert.equal(notesRepo.list({ collection: 'all' }).length, 0);
    assert.equal(notesRepo.list({ collection: 'trash' }).length, 1);

    notesRepo.restore(note.id);
    assert.equal(notesRepo.list({ collection: 'all' }).length, 1);

    notesRepo.permanentDelete(note.id);
    assert.equal(notesRepo.getById(note.id), null);
    const tombstones = db.prepare('SELECT * FROM tombstones WHERE entity_id = ?').all(note.id);
    assert.equal(tombstones.length, 1);
  });

  it('manages nested folders and safely preserves notes when deleting a folder', () => {
    const parent = foldersRepo.create({ name: 'Work' });
    const child = foldersRepo.create({ name: 'Projects', parentId: parent.id });
    assert.equal(child.parent_id, parent.id);

    const note = notesRepo.create({ title: 'Spec', folderId: child.id });
    foldersRepo.delete(child.id);

    const after = notesRepo.getById(note.id);
    assert.equal(after.folder_id, null);
  });

  it('creates and attaches tags to notes', () => {
    const note = notesRepo.create({ title: 'Tagged Note' });
    const tag1 = tagsRepo.create({ name: 'architecture', color: '#007AFF' });
    const tag2 = tagsRepo.create({ name: 'release', color: '#28CD41' });

    tagsRepo.setForNote(note.id, [tag1.id, tag2.id]);
    const filtered = notesRepo.list({ collection: 'tag', tagId: tag1.id });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].tags.length, 2);
  });

  it('creates validated backups and restores safely with pre-restore backup', () => {
    const note1 = notesRepo.create({ title: 'Before Backup', contentText: 'v1' });
    const backup = backupsRepo.createBackup('manual');
    const validation = backupsRepo.validateBackup(backup.id);
    assert.equal(validation.valid, true);

    notesRepo.update(note1.id, { title: 'Mutated After Backup' });
    notesRepo.create({ title: 'Extra Note' });
    assert.equal(notesRepo.list({ collection: 'all' }).length, 2);

    const res = backupsRepo.restoreBackup(backup.id);
    assert.equal(res.restored, true);
    assert.ok(res.safetyBackupId);

    const notesAfter = notesRepo.list({ collection: 'all' });
    assert.equal(notesAfter.length, 1);
    assert.equal(notesAfter[0].title, 'Before Backup');
  });

  it('persists preferences including designLanguage and appearance', () => {
    prefsRepo.set('designLanguage', 'sequoia');
    prefsRepo.set('appearance', 'dark');
    const all = prefsRepo.getAll();
    assert.equal(all.designLanguage, 'sequoia');
    assert.equal(all.appearance, 'dark');
  });

  it('manages separate whiteboards with CRUD, search, soft-delete, and tombstones', () => {
    const wbRepo = createWhiteboardsRepo(db);
    const wb = wbRepo.create({
      title: 'System Diagram',
      sceneJson: JSON.stringify({ elements: [{ id: 'rect-1', type: 'rectangle' }], appState: {}, files: {} })
    });
    assert.ok(wb.id);
    assert.equal(wb.local_revision, 1);
    // Ensure whiteboards are completely separate from notes
    assert.equal(notesRepo.list({ collection: 'all' }).length, 0);

    const updated = wbRepo.update(wb.id, { title: 'Updated Diagram', isPinned: true });
    assert.equal(updated.title, 'Updated Diagram');
    assert.equal(updated.is_pinned, true);
    assert.equal(updated.local_revision, 2);

    assert.equal(wbRepo.list({ search: 'Diagram' }).length, 1);
    wbRepo.softDelete(wb.id);
    assert.equal(wbRepo.list().length, 0);
    wbRepo.restore(wb.id);
    assert.equal(wbRepo.list().length, 1);
    wbRepo.permanentDelete(wb.id);
    assert.equal(wbRepo.getById(wb.id), null);
  });
});
