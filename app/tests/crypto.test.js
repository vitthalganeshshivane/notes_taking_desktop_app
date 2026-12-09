import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../database/db.js';
import { createCryptoService } from '../electron/services/cryptoService.js';

describe('AES-256-GCM Vault & Recovery', () => {
  let tmpDir;
  let db;
  let cryptoService;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-crypto-test-'));
    db = openDatabase(path.join(tmpDir, 'crypto.sqlite'));
    cryptoService = createCryptoService(db);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('encrypts, locks, unlocks, rejects wrong passwords, and recovers via DEK re-wrap', () => {
    const setup = cryptoService.setupVault('old-secret-pw');
    assert.ok(setup.dekHex);
    assert.equal(cryptoService.isUnlocked(), true);

    const secretText = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Top Secret"}]}]}';
    const ciphertext = cryptoService.encryptString(secretText);
    assert.notEqual(ciphertext, secretText);
    assert.ok(ciphertext.includes('"ct"'));

    // Lock vault -> decryption must fail
    cryptoService.lockVault();
    assert.equal(cryptoService.isUnlocked(), false);
    assert.throws(() => cryptoService.decryptString(ciphertext), /Vault is locked/);

    // Wrong password -> rejected
    assert.throws(() => cryptoService.unlockVault('wrong-password'), /Incorrect encryption password/);

    // Correct password -> unlocks and decrypts
    cryptoService.unlockVault('old-secret-pw');
    assert.equal(cryptoService.decryptString(ciphertext), secretText);

    // Recover using DEK (simulating OTP verification) -> set new password -> old ciphertext still decrypts!
    cryptoService.lockVault();
    cryptoService.resetVaultPasswordWithDek(setup.dekHex, 'new-recovered-pw');
    cryptoService.lockVault();
    cryptoService.unlockVault('new-recovered-pw');
    assert.equal(cryptoService.decryptString(ciphertext), secretText);
  });
});
