import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../config/database.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { hashToken } from '../utils/tokens.js';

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
      db.collection('mcp_tokens').deleteMany({ userId }),
      db.collection('users').deleteOne({ _id: userId })
    ]);
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

accountRoutes.post('/mcp-token', async (req, res, next) => {
  try {
    const db = await getDb();
    const rawToken = `notes_mcp_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(rawToken);
    const now = new Date().toISOString();

    await db.collection('mcp_tokens').deleteMany({ userId: req.user.id });
    await db.collection('mcp_tokens').insertOne({
      _id: tokenHash,
      userId: req.user.id,
      email: req.user.email,
      createdAt: now
    });

    const base = env.APPLICATION_URL.replace(/\/+$/, '');
    return res.status(201).json({
      token: rawToken,
      mcpUrl: `${base}/mcp`,
      createdAt: now
    });
  } catch (err) {
    return next(err);
  }
});

accountRoutes.delete('/mcp-token', async (req, res, next) => {
  try {
    const db = await getDb();
    await db.collection('mcp_tokens').deleteMany({ userId: req.user.id });
    return res.json({ revoked: true });
  } catch (err) {
    return next(err);
  }
});
