import { Router } from 'express';
import { getDb } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { syncRateLimiter } from '../middleware/rateLimit.js';
import { syncPushSchema } from '../validators/schemas.js';

export const syncRoutes = Router();

syncRoutes.use(requireAuth, syncRateLimiter);

async function nextSyncSeq(db, userId) {
  const result = await db
    .collection('users')
    .findOneAndUpdate({ _id: userId }, { $inc: { syncCursor: 1 } }, { returnDocument: 'after' });
  return result?.syncCursor ?? Date.now();
}

syncRoutes.post('/push', async (req, res, next) => {
  try {
    const { items } = syncPushSchema.parse(req.body);
    const db = await getDb();
    const userId = req.user.id;
    const results = [];

    for (const item of items) {
      const idemId = `${userId}:${item.idempotencyKey}`;
      const cached = await db.collection('idempotency_keys').findOne({ _id: idemId });
      if (cached) {
        results.push(cached.response);
        continue;
      }

      const colName =
        item.entityType === 'note'
          ? 'notes'
          : item.entityType === 'whiteboard'
            ? 'whiteboards'
            : item.entityType === 'folder'
              ? 'folders'
              : 'tags';
      const col = db.collection(colName);
      const existing = await col.findOne({ _id: item.entityId, userId });
      const baseRevision = Number(item.payload.cloud_revision ?? item.payload.cloudRevision ?? 0);

      let responseItem;

      if (existing && baseRevision < existing.revision) {
        responseItem = {
          queueId: item.queueId,
          entityType: item.entityType,
          entityId: item.entityId,
          status: 'conflict',
          serverDoc: existing
        };
      } else {
        const syncSeq = await nextSyncSeq(db, userId);
        const now = new Date().toISOString();
        const nextRevision = (existing?.revision || 0) + 1;

        let doc;
        if (item.operation === 'delete') {
          doc = {
            ...(existing || {}),
            _id: item.entityId,
            userId,
            deletedAt: item.payload.deletedAt || now,
            updatedAt: now,
            revision: nextRevision,
            syncSeq
          };
        } else if (item.entityType === 'note') {
          doc = {
            _id: item.entityId,
            userId,
            title: String(item.payload.title || ''),
            contentJson: String(item.payload.content_json || '{"type":"doc","content":[{"type":"paragraph"}]}'),
            contentText: String(item.payload.content_text || ''),
            folderId: item.payload.folder_id || null,
            isPinned: Boolean(item.payload.is_pinned),
            isFavorite: Boolean(item.payload.is_favorite),
            isEncrypted: Boolean(item.payload.is_encrypted),
            isArchived: Boolean(item.payload.is_archived),
            isEncrypted: Boolean(item.payload.is_encrypted),
            deletedAt: item.payload.deleted_at || null,
            createdAt: item.payload.created_at || now,
            updatedAt: item.payload.updated_at || now,
            revision: nextRevision,
            syncSeq
          };
        } else if (item.entityType === 'whiteboard') {
          doc = {
            _id: item.entityId,
            userId,
            title: String(item.payload.title || 'Untitled Whiteboard'),
            sceneJson: String(item.payload.scene_json || '{"elements":[],"appState":{},"files":{}}'),
            isPinned: Boolean(item.payload.is_pinned),
            isFavorite: Boolean(item.payload.is_favorite),
            isEncrypted: Boolean(item.payload.is_encrypted),
            deletedAt: item.payload.deleted_at || null,
            createdAt: item.payload.created_at || now,
            updatedAt: item.payload.updated_at || now,
            revision: nextRevision,
            syncSeq
          };
        } else if (item.entityType === 'folder') {
          doc = {
            _id: item.entityId,
            userId,
            name: String(item.payload.name || 'Untitled Folder'),
            parentId: item.payload.parent_id || null,
            sortOrder: Number(item.payload.sort_order || 0),
            deletedAt: item.payload.deleted_at || null,
            createdAt: item.payload.created_at || now,
            updatedAt: item.payload.updated_at || now,
            revision: nextRevision,
            syncSeq
          };
        } else {
          doc = {
            _id: item.entityId,
            userId,
            name: String(item.payload.name || ''),
            color: String(item.payload.color || '#007AFF'),
            deletedAt: item.payload.deleted_at || null,
            createdAt: item.payload.created_at || now,
            updatedAt: item.payload.updated_at || now,
            revision: nextRevision,
            syncSeq
          };
        }

        await col.replaceOne({ _id: item.entityId, userId }, doc, { upsert: true });
        responseItem = {
          queueId: item.queueId,
          entityType: item.entityType,
          entityId: item.entityId,
          status: 'accepted',
          revision: nextRevision,
          syncSeq
        };
      }

      await db.collection('idempotency_keys').insertOne({
        _id: idemId,
        response: responseItem,
        createdAt: new Date()
      }).catch(() => {});

      results.push(responseItem);
    }

    return res.json({ results });
  } catch (err) {
    return next(err);
  }
});

syncRoutes.get('/pull', async (req, res, next) => {
  try {
    const cursor = Math.max(0, Number(req.query.cursor || 0));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
    const db = await getDb();
    const userId = req.user.id;

    const [folders, notes, whiteboards] = await Promise.all([
      db.collection('folders').find({ userId, syncSeq: { $gt: cursor } }).sort({ syncSeq: 1 }).limit(limit).toArray(),
      db.collection('notes').find({ userId, syncSeq: { $gt: cursor } }).sort({ syncSeq: 1 }).limit(limit).toArray(),
      db.collection('whiteboards').find({ userId, syncSeq: { $gt: cursor } }).sort({ syncSeq: 1 }).limit(limit).toArray()
    ]);

    const combined = [
      ...folders.map((doc) => ({ entityType: 'folder', syncSeq: doc.syncSeq, doc })),
      ...notes.map((doc) => ({ entityType: 'note', syncSeq: doc.syncSeq, doc })),
      ...whiteboards.map((doc) => ({ entityType: 'whiteboard', syncSeq: doc.syncSeq, doc }))
    ].sort((a, b) => a.syncSeq - b.syncSeq);

    const sliced = combined.slice(0, limit);
    const nextCursor = sliced.length > 0 ? sliced[sliced.length - 1].syncSeq : cursor;

    return res.json({
      changes: sliced,
      nextCursor,
      hasMore: combined.length > limit
    });
  } catch (err) {
    return next(err);
  }
});
