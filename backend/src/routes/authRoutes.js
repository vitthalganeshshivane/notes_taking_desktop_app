import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import { signupSchema, loginSchema, refreshSchema } from '../validators/schemas.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } from '../utils/tokens.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { sendOtpEmail } from '../services/emailService.js';

const otpRequestSchema = z.object({
  email: z.string().email().max(200),
  purpose: z.enum(['account_password_reset', 'vault_password_reset']).default('account_password_reset')
});

const passwordResetSchema = z.object({
  email: z.string().email().max(200),
  otp: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(8).max(128)
});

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

authRoutes.post('/otp/request', async (req, res, next) => {
  try {
    const { email, purpose } = otpRequestSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase().trim();
    const db = await getDb();

    const user = await db.collection('users').findOne({ email: normalizedEmail });
    if (!user) {
      // Return 200 without leaking account existence
      return res.json({ sent: true });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashToken(`${normalizedEmail}:${purpose}:${otp}`);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.collection('otp_codes').deleteMany({ email: normalizedEmail, purpose });
    await db.collection('otp_codes').insertOne({
      _id: crypto.randomUUID(),
      email: normalizedEmail,
      purpose,
      otpHash,
      attempts: 0,
      expiresAt,
      createdAt: new Date().toISOString()
    });

    await sendOtpEmail({ toEmail: normalizedEmail, otp, purpose });
    return res.json({ sent: true });
  } catch (err) {
    return next(err);
  }
});

authRoutes.post('/password/reset', async (req, res, next) => {
  try {
    const { email, otp, newPassword } = passwordResetSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase().trim();
    const db = await getDb();

    const record = await db
      .collection('otp_codes')
      .findOne({ email: normalizedEmail, purpose: 'account_password_reset' });

    if (!record || record.expiresAt < new Date() || record.attempts >= 5) {
      return res.status(400).json({ error: 'Invalid or expired OTP code' });
    }

    const expectedHash = hashToken(`${normalizedEmail}:account_password_reset:${otp}`);
    if (record.otpHash !== expectedHash) {
      await db.collection('otp_codes').updateOne({ _id: record._id }, { $set: { attempts: record.attempts + 1 } });
      return res.status(400).json({ error: 'Incorrect OTP code' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    const user = await db.collection('users').findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ error: 'Account not found' });
    }

    await db.collection('users').updateOne(
      { _id: user._id },
      { $set: { passwordHash, updatedAt: new Date().toISOString() } }
    );
    await db.collection('refresh_tokens').updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date().toISOString() } }
    );
    await db.collection('otp_codes').deleteMany({ _id: record._id });

    return res.json({ reset: true });
  } catch (err) {
    return next(err);
  }
});
