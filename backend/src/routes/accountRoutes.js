import { Router } from 'express';
import { getDb } from '../config/database.js';
import { requireAuth } from '../middleware/auth.js';

export const accountRoutes = Router();

accountRoutes.use(requireAuth);

accountRoutes.get('/export', async (req, res, next) => {
  try {
    const db = await getDb();
    const userId = req.user.id;
    const [user, folders, notes, whiteboards, tags] = await Promise.all([
      db.collection('users').findOne({ _id: userId }, { projection: { passwordHash: 0 } }),
      db.collection('folders').find({ userId }).toArray(),
      db.collection('notes').find({ userId }).toArray(),
      db.collection('whiteboards').find({ userId }).toArray(),
      db.collection('tags').find({ userId }).toArray()
    ]);
    return res.json({ exportedAt: new Date().toISOString(), user, folders, notes, whiteboards, tags });
  } catch (err) {
    return next(err);
  }
});

accountRoutes.delete('/', async (req, res, next) => {
  try {
    const db = await getDb();
    const userId = req.user.id;
    await Promise.all([
      db.collection('notes').deleteMany({ userId }),
      db.collection('whiteboards').deleteMany({ userId }),
      db.collection('folders').deleteMany({ userId }),
      db.collection('tags').deleteMany({ userId }),
      db.collection('cloud_backups').deleteMany({ userId }),
      db.collection('refresh_tokens').deleteMany({ userId }),
      db.collection('users').deleteOne({ _id: userId })
    ]);
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});
