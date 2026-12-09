import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../config/database.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { hashToken } from '../utils/tokens.js';

export const vaultRoutes = Router();
vaultRoutes.use(requireAuth);

function getServerRecoveryKey() {
  return crypto.createHash('sha256').update(env.ENCRYPTION_RECOVERY_SECRET).digest();
}

function wrapDek(dekHex) {
  const key = getServerRecoveryKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(dekHex, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: encrypted.toString('hex')
  });
}

function unwrapDek(wrappedJson) {
  const { iv, tag, ct } = JSON.parse(wrappedJson);
  const key = getServerRecoveryKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(ct, 'hex')), decipher.final()]);
  return plain.toString('utf8');
}

const escrowSchema = z.object({
  dekHex: z.string().regex(/^[0-9a-fA-F]{64}$/),
  passwordSalt: z.string().min(16),
  wrappedDekByPassword: z.string().min(10)
});

const recoverSchema = z.object({
  otp: z.string().regex(/^\d{6}$/)
});

vaultRoutes.post('/escrow', async (req, res, next) => {
  try {
    const { dekHex, passwordSalt, wrappedDekByPassword } = escrowSchema.parse(req.body);
    const db = await getDb();
    const now = new Date().toISOString();

    await db.collection('vault_keys').replaceOne(
      { userId: req.user.id },
      {
        _id: req.user.id,
        userId: req.user.id,
        passwordSalt,
        wrappedDekByPassword,
        serverWrappedDek: wrapDek(dekHex),
        updatedAt: now
      },
      { upsert: true }
    );

    return res.json({ escrowed: true });
  } catch (err) {
    return next(err);
  }
});

vaultRoutes.get('/metadata', async (req, res, next) => {
  try {
    const db = await getDb();
    const doc = await db.collection('vault_keys').findOne(
      { userId: req.user.id },
      { projection: { serverWrappedDek: 0 } }
    );
    return res.json({ configured: Boolean(doc), vault: doc || null });
  } catch (err) {
    return next(err);
  }
});

vaultRoutes.post('/recover', async (req, res, next) => {
  try {
    const { otp } = recoverSchema.parse(req.body);
    const normalizedEmail = req.user.email.toLowerCase().trim();
    const db = await getDb();

    const record = await db
      .collection('otp_codes')
      .findOne({ email: normalizedEmail, purpose: 'vault_password_reset' });

    if (!record || record.expiresAt < new Date() || record.attempts >= 5) {
      return res.status(400).json({ error: 'Invalid or expired OTP code' });
    }

    const expectedHash = hashToken(`${normalizedEmail}:vault_password_reset:${otp}`);
    if (record.otpHash !== expectedHash) {
      await db.collection('otp_codes').updateOne({ _id: record._id }, { $set: { attempts: record.attempts + 1 } });
      return res.status(400).json({ error: 'Incorrect OTP code' });
    }

    const vaultDoc = await db.collection('vault_keys').findOne({ userId: req.user.id });
    if (!vaultDoc?.serverWrappedDek) {
      return res.status(404).json({ error: 'No recovery vault key found for this account' });
    }

    const dekHex = unwrapDek(vaultDoc.serverWrappedDek);
    await db.collection('otp_codes').deleteMany({ _id: record._id });
    return res.json({ dekHex });
  } catch (err) {
    return next(err);
  }
});
