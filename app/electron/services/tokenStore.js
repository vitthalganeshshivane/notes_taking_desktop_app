import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { safeStorage } = createRequire(import.meta.url)('electron');

export function createTokenStore(userDataDir) {
  const tokenFile = path.join(userDataDir, 'session.enc');
  let memorySession = null;

  return {
    isSecureStorageAvailable() {
      return safeStorage.isEncryptionAvailable();
    },

    saveTokens({ accessToken, refreshToken }) {
      const json = JSON.stringify({ accessToken, refreshToken });
      if (safeStorage.isEncryptionAvailable()) {
        const encrypted = safeStorage.encryptString(json);
        fs.writeFileSync(tokenFile, encrypted);
      } else {
        memorySession = { accessToken, refreshToken };
      }
    },

    loadTokens() {
      if (safeStorage.isEncryptionAvailable() && fs.existsSync(tokenFile)) {
        try {
          const buf = fs.readFileSync(tokenFile);
          const decrypted = safeStorage.decryptString(buf);
          return JSON.parse(decrypted);
        } catch {
          return null;
        }
      }
      return memorySession;
    },

    clearTokens() {
      memorySession = null;
      if (fs.existsSync(tokenFile)) {
        try {
          fs.unlinkSync(tokenFile);
        } catch {
          // ignore
        }
      }
    }
  };
}
