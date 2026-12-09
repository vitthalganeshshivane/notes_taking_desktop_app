import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';

export const ADMIN_EMAIL = 'vitthalganeshshivane@gmail.com';

export function normalizeExcalidrawLib(raw) {
  const list = Array.isArray(raw?.libraryItems)
    ? raw.libraryItems
    : Array.isArray(raw?.library)
      ? raw.library
      : [];

  return list
    .map((entry, idx) => {
      if (Array.isArray(entry)) {
        return {
          id: `v1-${idx}-${crypto.createHash('md5').update(JSON.stringify(entry)).digest('hex').slice(0, 8)}`,
          status: 'published',
          name: `Item ${idx + 1}`,
          created: Date.now(),
          elements: entry
        };
      }
      if (entry && Array.isArray(entry.elements)) {
        return {
          id: entry.id || crypto.randomUUID(),
          status: entry.status || 'published',
          name: entry.name || `Item ${idx + 1}`,
          created: entry.created || Date.now(),
          elements: entry.elements
        };
      }
      return null;
    })
    .filter(Boolean);
}

const uploadSchema = z.object({
  category: z.string().trim().min(1).max(80),
  libraryItems: z.array(z.record(z.string(), z.unknown())).optional(),
  library: z.array(z.unknown()).optional(),
  replaceCategory: z.boolean().optional().default(false)
});

function requireAdmin(req, res, next) {
  if (!req.user?.email || req.user.email.toLowerCase() !== ADMIN_EMAIL) {
    return res.status(403).json({
      error: `Forbidden: only ${ADMIN_EMAIL} is authorized to upload or manage cloud icon libraries.`
    });
  }
  return next();
}

export const libraryRoutes = Router();

libraryRoutes.use(requireAuth);

// Any signed-in user can list categories
libraryRoutes.get('/categories', async (req, res, next) => {
  try {
    const db = await getDb();
    const categories = await db
      .collection('icon_libraries')
      .aggregate([
        {
          $group: {
            _id: '$category',
            count: { $sum: 1 },
            updatedAt: { $max: '$updatedAt' }
          }
        },
        { $sort: { _id: 1 } }
      ])
      .toArray();

    return res.json({
      isAdmin: req.user.email?.toLowerCase() === ADMIN_EMAIL,
      categories: categories.map((c) => ({
        category: c._id,
        count: c.count,
        updatedAt: c.updatedAt
      }))
    });
  } catch (err) {
    return next(err);
  }
});

// Any signed-in user can fetch library items for a category
libraryRoutes.get('/', async (req, res, next) => {
  try {
    const category = String(req.query.category || '').trim();
    if (!category) {
      return res.status(400).json({ error: 'category query parameter is required' });
    }
    const db = await getDb();
    const docs = await db
      .collection('icon_libraries')
      .find({ category })
      .sort({ orderIndex: 1 })
      .toArray();

    return res.json({
      category,
      items: docs.map((d) => d.item)
    });
  } catch (err) {
    return next(err);
  }
});

// Only vitthalganeshshivane@gmail.com can upload icon libraries
libraryRoutes.post('/upload', requireAdmin, async (req, res, next) => {
  try {
    const parsed = uploadSchema.parse(req.body);
    const items = normalizeExcalidrawLib(parsed);
    if (items.length === 0) {
      return res.status(400).json({ error: 'No valid Excalidraw library items found in payload' });
    }

    const db = await getDb();
    const col = db.collection('icon_libraries');
    if (parsed.replaceCategory) {
      await col.deleteMany({ category: parsed.category });
    }

    const now = new Date().toISOString();
    const ops = items.map((item, idx) => ({
      replaceOne: {
        filter: { _id: `${parsed.category}::${item.id}` },
        replacement: {
          _id: `${parsed.category}::${item.id}`,
          category: parsed.category,
          itemId: item.id,
          name: item.name || '',
          orderIndex: idx,
          item,
          uploadedBy: req.user.email.toLowerCase(),
          updatedAt: now
        },
        upsert: true
      }
    }));

    await col.bulkWrite(ops, { ordered: false });
    return res.status(201).json({
      category: parsed.category,
      uploadedCount: items.length
    });
  } catch (err) {
    return next(err);
  }
});

// Only vitthalganeshshivane@gmail.com can delete a category
libraryRoutes.delete('/:category', requireAdmin, async (req, res, next) => {
  try {
    const db = await getDb();
    const result = await db.collection('icon_libraries').deleteMany({ category: req.params.category });
    return res.json({ deletedCount: result.deletedCount });
  } catch (err) {
    return next(err);
  }
});
