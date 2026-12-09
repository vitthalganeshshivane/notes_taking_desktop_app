export const migration003 = {
  version: 3,
  name: '003_encryption',
  up(db) {
    db.exec(`
      ALTER TABLE notes ADD COLUMN is_encrypted INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE whiteboards ADD COLUMN is_encrypted INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE IF NOT EXISTS vault_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        password_salt TEXT NOT NULL,
        wrapped_dek TEXT NOT NULL,
        kdf_algo TEXT NOT NULL DEFAULT 'scrypt-v1',
        updated_at TEXT NOT NULL
      );
    `);
  }
};
