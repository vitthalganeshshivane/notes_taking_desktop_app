import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../database/db.js';
import { createNotesRepo } from '../database/repositories/notesRepo.js';
import { createSyncRepo } from '../database/repositories/syncRepo.js';
import { createSyncService } from '../electron/services/syncService.js';

describe('Cloud Synchronization Engine', () => {
  let tmpDir;
  let db;
  let notesRepo;
  let syncRepo;
  let memoryTokens;
  let tokenStore;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-sync-test-'));
    db = openDatabase(path.join(tmpDir, 'sync.sqlite'));
    notesRepo = createNotesRepo(db);
    syncRepo = createSyncRepo(db);
    memoryTokens = null;
    tokenStore = {
      isSecureStorageAvailable: () => true,
      saveTokens: (t) => { memoryTokens = t; },
      loadTokens: () => memoryTokens,
      clearTokens: () => { memoryTokens = null; }
    };
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('preserves existing local notes on signup and uploads them incrementally', async () => {
    const localNote = notesRepo.create({ title: 'Offline Note', contentText: 'Local work' });

    globalThis.fetch = async (url, opts) => {
      if (url.endsWith('/api/auth/signup')) {
        return new Response(
          JSON.stringify({
            user: { id: 'u1', email: 'test@example.com', displayName: 'Test' },
            accessToken: 'acc-1',
            refreshToken: 'ref-1'
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/api/sync/push')) {
        const body = JSON.parse(opts.body);
        return new Response(
          JSON.stringify({
            results: body.items.map((it) => ({
              queueId: it.queueId,
              entityType: it.entityType,
              entityId: it.entityId,
              status: 'accepted',
              revision: 1,
              syncSeq: 1
            }))
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/sync/pull')) {
        return new Response(JSON.stringify({ changes: [], nextCursor: 1, hasMore: false }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const syncService = createSyncService({ syncRepo, notesRepo, tokenStore });
    const res = await syncService.signup({
      serverUrl: 'http://localhost:4000',
      email: 'test@example.com',
      password: 'password123',
      displayName: 'Test'
    });

    assert.equal(res.initialLocalRecords.unsyncedNotes, 1);
    assert.equal(res.enqueued, 1);
    assert.equal(res.syncResult.pushed, 1);

    const after = notesRepo.getById(localNote.id);
    assert.equal(after.title, 'Offline Note');
    assert.equal(after.cloud_revision, 1);
    assert.equal(syncRepo.getPendingQueue().length, 0);
  });

  it('creates an accessible conflict copy instead of overwriting concurrent edits', async () => {
    syncRepo.setAccountState({ userId: 'u1', email: 'test@example.com', displayName: 'Test', serverUrl: 'http://localhost:4000' });
    tokenStore.saveTokens({ accessToken: 'acc-1', refreshToken: 'ref-1' });

    const note = notesRepo.create({ title: 'Shared Note', contentText: 'Local offline edit' });

    globalThis.fetch = async (url, opts) => {
      if (url.endsWith('/api/sync/push')) {
        const body = JSON.parse(opts.body);
        return new Response(
          JSON.stringify({
            results: body.items.map((it) => ({
              queueId: it.queueId,
              entityType: it.entityType,
              entityId: it.entityId,
              status: 'conflict',
              serverDoc: {
                _id: note.id,
                title: 'Shared Note',
                contentJson: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Remote edit' }] }] }),
                contentText: 'Remote edit',
                revision: 5,
                updatedAt: new Date().toISOString()
              }
            }))
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ changes: [], nextCursor: 5, hasMore: false }), { status: 200 });
    };

    const syncService = createSyncService({ syncRepo, notesRepo, tokenStore });
    const res = await syncService.syncNow();

    assert.equal(res.conflictsCreated, 1);
    const conflicts = syncRepo.getConflicts();
    assert.equal(conflicts.length, 1);
    assert.ok(conflicts[0].title.includes('[Conflict]'));
    assert.equal(conflicts[0].content_text, 'Local offline edit');

    const primary = notesRepo.getById(note.id);
    assert.equal(primary.content_text, 'Remote edit');
    assert.equal(primary.cloud_revision, 5);
  });

  it('deduplicates multiple local edits to the same note in sync_queue to prevent self-conflicts', async () => {
    syncRepo.setAccountState({ userId: 'u1', email: 'test@example.com', displayName: 'Test', serverUrl: 'http://localhost:4000' });
    tokenStore.saveTokens({ accessToken: 'acc-1', refreshToken: 'ref-1' });

    const note = notesRepo.create({ title: 'Draft', contentText: 'v1' });
    notesRepo.update(note.id, { title: 'Draft v2', contentText: 'v2' });
    notesRepo.update(note.id, { title: 'Draft v3', contentText: 'v3' });
    notesRepo.update(note.id, { title: 'Draft v4', contentText: 'v4' });

    const queued = syncRepo.getPendingQueue();
    assert.equal(queued.length, 1);
    assert.equal(JSON.parse(queued[0].payload_json).title, 'Draft v4');
  });
});
