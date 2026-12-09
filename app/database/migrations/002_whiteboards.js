export const migration002 = {
  version: 2,
  name: '002_whiteboards',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS whiteboards (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        scene_json TEXT NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        local_revision INTEGER NOT NULL DEFAULT 1,
        cloud_revision INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_whiteboards_updated ON whiteboards(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_whiteboards_deleted ON whiteboards(deleted_at);
    `);
  }
};
