import crypto from 'node:crypto';

function deriveKey(password, saltHex) {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
}

function aesGcmEncrypt(keyBuf, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: encrypted.toString('hex')
  });
}

function aesGcmDecrypt(keyBuf, envelopeStr) {
  const { v, iv, tag, ct } = JSON.parse(envelopeStr);
  if (v !== 1) throw new Error('Unsupported encryption envelope version');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  const plain = Buffer.concat([decipher.update(Buffer.from(ct, 'hex')), decipher.final()]);
  return plain.toString('utf8');
}

export function createCryptoService(db) {
  let unlockedDek = null;

  return {
    getVaultRow() {
      return db.prepare('SELECT * FROM vault_config WHERE id = 1').get() || null;
    },

    getStatus() {
      const row = this.getVaultRow();
      return {
        configured: Boolean(row),
        unlocked: Boolean(unlockedDek)
      };
    },

    setupVault(password) {
      if (!password || password.length < 6) {
        throw new Error('Encryption password must be at least 6 characters');
      }
      const existing = this.getVaultRow();
      if (existing) {
        throw new Error('Encryption vault is already configured');
      }

      const dek = crypto.randomBytes(32);
      const saltHex = crypto.randomBytes(16).toString('hex');
      const kek = deriveKey(password, saltHex);
      const wrappedDek = aesGcmEncrypt(kek, dek.toString('hex'));
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO vault_config (id, password_salt, wrapped_dek, kdf_algo, updated_at)
        VALUES (1, ?, ?, 'scrypt-v1', ?)
      `).run(saltHex, wrappedDek, now);

      unlockedDek = dek;
      return {
        dekHex: dek.toString('hex'),
        passwordSalt: saltHex,
        wrappedDekByPassword: wrappedDek
      };
    },

    unlockVault(password) {
      const row = this.getVaultRow();
      if (!row) throw new Error('Encryption vault is not configured');
      const kek = deriveKey(password, row.password_salt);
      try {
        const dekHex = aesGcmDecrypt(kek, row.wrapped_dek);
        unlockedDek = Buffer.from(dekHex, 'hex');
        return true;
      } catch {
        throw new Error('Incorrect encryption password');
      }
    },

    lockVault() {
      if (unlockedDek) {
        unlockedDek.fill(0);
        unlockedDek = null;
      }
      return { locked: true };
    },

    resetVaultPasswordWithDek(dekHex, newPassword) {
      if (!newPassword || newPassword.length < 6) {
        throw new Error('New encryption password must be at least 6 characters');
      }
      const dek = Buffer.from(dekHex, 'hex');
      if (dek.length !== 32) throw new Error('Invalid recovered DEK');

      const saltHex = crypto.randomBytes(16).toString('hex');
      const kek = deriveKey(newPassword, saltHex);
      const wrappedDek = aesGcmEncrypt(kek, dekHex);
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO vault_config (id, password_salt, wrapped_dek, kdf_algo, updated_at)
        VALUES (1, ?, ?, 'scrypt-v1', ?)
        ON CONFLICT(id) DO UPDATE SET
          password_salt = excluded.password_salt,
          wrapped_dek = excluded.wrapped_dek,
          updated_at = excluded.updated_at
      `).run(saltHex, wrappedDek, now);

      unlockedDek = dek;
      return {
        dekHex,
        passwordSalt: saltHex,
        wrappedDekByPassword: wrappedDek
      };
    },

    isUnlocked() {
      return Boolean(unlockedDek);
    },

    encryptString(plaintext) {
      if (!unlockedDek) throw new Error('Vault is locked');
      return aesGcmEncrypt(unlockedDek, plaintext);
    },

    decryptString(envelopeStr) {
      if (!unlockedDek) throw new Error('Vault is locked');
      return aesGcmDecrypt(unlockedDek, envelopeStr);
    }
  };
}
