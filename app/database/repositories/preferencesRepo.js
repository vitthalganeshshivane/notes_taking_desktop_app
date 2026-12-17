export const DEFAULT_PREFERENCES = Object.freeze({
  designLanguage: 'liquid-glass',
  appearance: 'system',
  sidebarWidth: 224,
  notesListWidth: 276,
  sidebarCollapsed: false,
  notesListCollapsed: false,
  editorWidth: 'comfortable',
  fontSize: 15,
  autoBackupEnabled: true,
  launchAtStartup: false,
  minimizeToTray: true,
  syncServerUrl: 'https://notestakingdesktopapp.vercel.app',
  autoSyncEnabled: true,
  autoSyncIntervalMinutes: 1
});

export function createPreferencesRepo(db) {
  return {
    getAll() {
      const rows = db.prepare('SELECT key, value_json FROM preferences').all();
      const prefs = { ...DEFAULT_PREFERENCES };
      for (const row of rows) {
        try {
          prefs[row.key] = JSON.parse(row.value_json);
        } catch {
          // ignore malformed preference
        }
      }
      return prefs;
    },

    set(key, value) {
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO preferences (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `).run(key, JSON.stringify(value), now);
      return this.getAll();
    }
  };
}
