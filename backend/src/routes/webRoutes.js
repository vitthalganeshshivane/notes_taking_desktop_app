import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';

export const webRoutes = Router();
webRoutes.use(requireAuth);

webRoutes.get('/meta', async (req, res, next) => {
  try {
    const db = await getDb();
    const doc = await db.collection('web_meta').findOne({ _id: req.user.id });
    return res.json({
      preferences: doc?.preferences || {},
      tags: Array.isArray(doc?.tags) ? doc.tags : [],
      noteTags: doc?.noteTags && typeof doc.noteTags === 'object' ? doc.noteTags : {}
    });
  } catch (err) {
    return next(err);
  }
});

const metaSchema = z.object({
  preferences: z.record(z.string(), z.any()).optional(),
  tags: z.array(z.any()).optional(),
  noteTags: z.record(z.string(), z.array(z.string())).optional()
});

webRoutes.put('/meta', async (req, res, next) => {
  try {
    const parsed = metaSchema.parse(req.body);
    const db = await getDb();
    const update = { updatedAt: new Date().toISOString() };
    if (parsed.preferences !== undefined) update.preferences = parsed.preferences;
    if (parsed.tags !== undefined) update.tags = parsed.tags;
    if (parsed.noteTags !== undefined) update.noteTags = parsed.noteTags;

    await db.collection('web_meta').updateOne(
      { _id: req.user.id },
      { $set: { userId: req.user.id, ...update } },
      { upsert: true }
    );
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});
