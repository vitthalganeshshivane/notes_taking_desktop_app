import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';
import { createBackupSchema } from '../validators/schemas.js';

export const backupRoutes = Router();

backupRoutes.use(requireAuth);

backupRoutes.get('/', async (req, res, next) => {
  try {
    const db = await getDb();
    const backups = await db
      .collection('cloud_backups')
      .find({ userId: req.user.id }, { projection: { snapshotJson: 0 } })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    return res.json({ backups });
  } catch (err) {
    return next(err);
  }
});

backupRoutes.post('/', async (req, res, next) => {
  try {
    const { noteCount, snapshotJson } = createBackupSchema.parse(req.body);
    const db = await getDb();
    const doc = {
      _id: crypto.randomUUID(),
      userId: req.user.id,
      noteCount,
      snapshotJson,
      createdAt: new Date().toISOString()
    };
    await db.collection('cloud_backups').insertOne(doc);
    return res.status(201).json({ id: doc._id, noteCount, createdAt: doc.createdAt });
  } catch (err) {
    return next(err);
  }
});

backupRoutes.post('/:id/restore', async (req, res, next) => {
  try {
    const db = await getDb();
    const backup = await db.collection('cloud_backups').findOne({ _id: req.params.id, userId: req.user.id });
    if (!backup) return res.status(404).json({ error: 'Cloud backup not found' });
    return res.json({ id: backup._id, snapshotJson: backup.snapshotJson, createdAt: backup.createdAt });
  } catch (err) {
    return next(err);
  }
});
