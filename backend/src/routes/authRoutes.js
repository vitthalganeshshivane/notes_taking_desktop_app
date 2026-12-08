import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../config/database.js';
import { signupSchema, loginSchema, refreshSchema } from '../validators/schemas.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } from '../utils/tokens.js';
import { authRateLimiter } from '../middleware/rateLimit.js';

export const authRoutes = Router();

authRoutes.use(authRateLimiter);

authRoutes.post('/signup', async (req, res, next) => {
  try {
    const { email, password, displayName } = signupSchema.parse(req.body);
    const db = await getDb();
    const normalizedEmail = email.toLowerCase().trim();

    const existing = await db.collection('users').findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 12);

    const user = {
      _id: userId,
      email: normalizedEmail,
      passwordHash,
      displayName: displayName || normalizedEmail.split('@')[0],
      syncCursor: 0,
      createdAt: now,
      updatedAt: now
    };
    await db.collection('users').insertOne(user);

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    await db.collection('refresh_tokens').insertOne({
      _id: crypto.randomUUID(),
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
      revokedAt: null,
      createdAt: now
    });

    return res.status(201).json({
      user: { id: userId, email: user.email, displayName: user.displayName },
      accessToken,
      refreshToken
    });
  } catch (err) {
    return next(err);
  }
});

authRoutes.post('/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const db = await getDb();
    const normalizedEmail = email.toLowerCase().trim();

    const user = await db.collection('users').findOne({ email: normalizedEmail });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const now = new Date().toISOString();
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    await db.collection('refresh_tokens').insertOne({
      _id: crypto.randomUUID(),
      userId: user._id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
      revokedAt: null,
      createdAt: now
    });

    return res.json({
      user: { id: user._id, email: user.email, displayName: user.displayName },
      accessToken,
      refreshToken
    });
  } catch (err) {
    return next(err);
  }
});

authRoutes.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const payload = verifyRefreshToken(refreshToken);
    const db = await getDb();

    const tokenHash = hashToken(refreshToken);
    const stored = await db.collection('refresh_tokens').findOne({ tokenHash, revokedAt: null });
    if (!stored || stored.expiresAt < new Date()) {
      return res.status(401).json({ error: 'Refresh token invalid or revoked' });
    }

    const user = await db.collection('users').findOne({ _id: payload.sub });
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Rotate refresh token
    await db.collection('refresh_tokens').updateOne({ _id: stored._id }, { $set: { revokedAt: new Date().toISOString() } });
    const nextAccess = signAccessToken(user);
    const nextRefresh = signRefreshToken(user);
    await db.collection('refresh_tokens').insertOne({
      _id: crypto.randomUUID(),
      userId: user._id,
      tokenHash: hashToken(nextRefresh),
      expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
      revokedAt: null,
      createdAt: new Date().toISOString()
    });

    return res.json({ accessToken: nextAccess, refreshToken: nextRefresh });
  } catch (err) {
    return next(err);
  }
});

authRoutes.post('/logout', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const db = await getDb();
    await db
      .collection('refresh_tokens')
      .updateOne({ tokenHash: hashToken(refreshToken) }, { $set: { revokedAt: new Date().toISOString() } });
    return res.json({ loggedOut: true });
  } catch (err) {
    return next(err);
  }
});
