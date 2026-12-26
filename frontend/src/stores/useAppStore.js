import { create } from 'zustand';
import { applyThemeAttributes } from '../utils/theme.js';

const api = () => window.electronAPI;

export const useAppStore = create((set, get) => ({
  platform: 'win32',
  isMaximized: false,
  preferences: {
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
  },

  folders: [],
  tags: [],
  notes: [],
  counts: { all: 0, favorites: 0, pinned: 0, archived: 0, trash: 0 },
  activeNote: null,

  workspaceMode: 'notes', // 'notes' | 'whiteboards'
  whiteboards: [],
  selectedWhiteboardId: null,
  activeWhiteboard: null,
  whiteboardSearch: '',
  whiteboardSaveStatus: 'saved',

  collection: 'all', // 'all' | 'recent' | 'favorites' | 'pinned' | 'archived' | 'trash' | 'folder' | 'tag'
  selectedFolderId: null,
  selectedTagId: null,
  selectedNoteId: null,
  searchQuery: '',
  sortBy: 'updated_at',
  sortOrder: 'desc',

  saveStatus: 'saved', // 'saved' | 'saving' | 'error'
  lastSavedAt: null,
  showFormatBar: true,
  findOpen: false,
  settingsOpen: false,
  settingsTab: 'appearance',

  syncStatus: {
    connected: false,
    account: null,
    pending: { unsyncedNotes: 0, unsyncedFolders: 0, queuedCount: 0 },
    conflictCount: 0,
    isSyncing: false,
    lastError: null,
    secureStorageAvailable: true
  },
  vaultStatus: {
    configured: false,
    unlocked: false
  },

  toast: null,
  showToast(message, type = 'info') {
    set({ toast: { id: Date.now(), message, type } });
    setTimeout(() => {
      set((s) => (s.toast && Date.now() - s.toast.id >= 2900 ? { toast: null } : s));
    }, 3000);
  },

  async initialize() {
    if (!api()) return;
    const [platform, isMaximized, prefs, folders, tags, syncStatus, vaultStatus] = await Promise.all([
      api().window.getPlatform(),
      api().window.isMaximized(),
      api().preferences.getAll(),
      api().folders.list(),
      api().tags.list(),
      api().sync.getStatus(),
      api().vault?.getStatus ? api().vault.getStatus() : Promise.resolve({ configured: false, unlocked: false })
    ]);

    applyThemeAttributes(prefs.designLanguage, prefs.appearance);
    set({ platform, isMaximized, preferences: prefs, folders, tags, syncStatus, vaultStatus });
    await Promise.all([get().loadNotes(), get().loadWhiteboards()]);
  },

  async refreshVaultStatus() {
    if (!api()?.vault) return;
    const vaultStatus = await api().vault.getStatus();
    set({ vaultStatus });
  },

  async unlockVault(password) {
    if (!api()?.vault) return;
    const vaultStatus = await api().vault.unlock(password);
    set({ vaultStatus });
    await Promise.all([get().loadNotes(), get().loadWhiteboards()]);
    get().showToast('Vault unlocked');
  },

  async lockVault() {
    if (!api()?.vault) return;
    const vaultStatus = await api().vault.lock();
    set({ vaultStatus });
    await Promise.all([get().loadNotes(), get().loadWhiteboards()]);
    get().showToast('Vault locked');
  },

  async toggleItemLock(type, id, encrypt) {
    if (!api()?.vault) return;
    const status = await api().vault.getStatus();
    if (!status.configured || !status.unlocked) {
      get().openSettings('sync');
      get().showToast('Set up or unlock your Encryption Vault first');
      return;
    }
    await api().vault.toggleItemLock({ type, id, encrypt });
    if (type === 'note') await get().loadNotes();
    else await get().loadWhiteboards();
    get().showToast(encrypt ? 'Encrypted with password' : 'Encryption removed');
  },

  setWorkspaceMode(workspaceMode) {
    set({ workspaceMode });
  },

  async loadWhiteboards() {
    if (!api()?.whiteboards) return;
    const { whiteboardSearch, selectedWhiteboardId } = get();
    const whiteboards = await api().whiteboards.list({ search: whiteboardSearch });
    let nextId = selectedWhiteboardId;
    if (!whiteboards.some((w) => w.id === nextId)) {
      nextId = whiteboards.length > 0 ? whiteboards[0].id : null;
    }
    const activeWhiteboard = nextId ? await api().whiteboards.get(nextId) : null;
    set({ whiteboards, selectedWhiteboardId: nextId, activeWhiteboard });
  },

  async selectWhiteboard(id) {
    set({ selectedWhiteboardId: id });
    if (typeof window !== 'undefined' && window.innerWidth <= 640) {
      set((s) => ({
        preferences: { ...s.preferences, notesListCollapsed: true, sidebarCollapsed: true }
      }));
    }
    if (!api()?.whiteboards || !id) {
      set({ activeWhiteboard: null });
      return;
    }
    const activeWhiteboard = await api().whiteboards.get(id);
    set({ activeWhiteboard });
  },

  async setWhiteboardSearch(whiteboardSearch) {
    set({ whiteboardSearch });
    await get().loadWhiteboards();
  },

  async createWhiteboard() {
    if (!api()?.whiteboards) return null;
    const created = await api().whiteboards.create({ title: 'Untitled Whiteboard' });
    await get().loadWhiteboards();
    await get().selectWhiteboard(created.id);
    await get().refreshSyncStatus();
    return created;
  },

  async updateWhiteboard(id, patch) {
    if (!api()?.whiteboards) return;
    set({ whiteboardSaveStatus: 'saving' });
    try {
      const updated = await api().whiteboards.update({ id, ...patch });
      set((s) => ({
        activeWhiteboard: s.activeWhiteboard?.id === id ? updated : s.activeWhiteboard,
        whiteboards: s.whiteboards.map((w) => (w.id === id ? { ...w, ...updated } : w)),
        whiteboardSaveStatus: 'saved'
      }));
      if (patch.isPinned !== undefined || patch.isFavorite !== undefined) {
        await get().loadWhiteboards();
      }
      await get().refreshSyncStatus();
    } catch (err) {
      set({ whiteboardSaveStatus: 'error' });
      get().showToast(`Whiteboard save failed: ${err.message}`, 'error');
    }
  },

  async deleteWhiteboard(id) {
    if (!api()?.whiteboards) return;
    await api().whiteboards.softDelete(id);
    await get().loadWhiteboards();
    await get().refreshSyncStatus();
    get().showToast('Whiteboard deleted');
  },

  async setPreference(key, value) {
    const nextPrefs = { ...get().preferences, [key]: value };
    set({ preferences: nextPrefs });
    if (key === 'designLanguage' || key === 'appearance') {
      applyThemeAttributes(nextPrefs.designLanguage, nextPrefs.appearance);
    }
    if (api()) {
      const saved = await api().preferences.set(key, value);
      set({ preferences: saved });
    }
  },

  async loadFolders() {
    if (!api()) return;
    const folders = await api().folders.list();
    set({ folders });
  },

  async loadTags() {
    if (!api()) return;
    const tags = await api().tags.list();
    set({ tags });
  },

  async loadNotes() {
    if (!api()) return;
    const { collection, selectedFolderId, selectedTagId, searchQuery, sortBy, sortOrder, selectedNoteId } = get();
    const res = await api().notes.list({
      collection,
      folderId: selectedFolderId,
      tagId: selectedTagId,
      search: searchQuery,
      sortBy,
      sortOrder
    });

    const notes = res.notes || [];
    let nextSelectedId = selectedNoteId;
    if (!notes.some((n) => n.id === nextSelectedId)) {
      nextSelectedId = notes.length > 0 ? notes[0].id : null;
    }

    const activeNote = nextSelectedId ? await api().notes.get(nextSelectedId) : null;
    set({ notes, counts: res.counts, selectedNoteId: nextSelectedId, activeNote });
  },

  async selectCollection(collection, { folderId = null, tagId = null } = {}) {
    set({ collection, selectedFolderId: folderId, selectedTagId: tagId });
    if (typeof window !== 'undefined' && window.innerWidth <= 1024) {
      set((s) => ({
        preferences: {
          ...s.preferences,
          sidebarCollapsed: true,
          ...(window.innerWidth <= 640 ? { notesListCollapsed: false } : {})
        }
      }));
    }
    await get().loadNotes();
  },

  async selectNote(noteId) {
    set({ selectedNoteId: noteId });
    if (typeof window !== 'undefined' && window.innerWidth <= 640) {
      set((s) => ({
        preferences: { ...s.preferences, notesListCollapsed: true, sidebarCollapsed: true }
      }));
    }
    if (!api() || !noteId) {
      set({ activeNote: null });
      return;
    }
    const activeNote = await api().notes.get(noteId);
    set({ activeNote });
  },

  async setSearchQuery(searchQuery) {
    set({ searchQuery });
    await get().loadNotes();
  },

  async setSort(sortBy, sortOrder) {
    set({ sortBy, sortOrder });
    await get().loadNotes();
  },

  async createNote() {
    if (!api()) return null;
    const { collection, selectedFolderId } = get();
    const folderId = collection === 'folder' ? selectedFolderId : null;
    const created = await api().notes.create({ title: '', folderId });
    if (collection === 'trash' || collection === 'archived') {
      set({ collection: 'all', selectedFolderId: null, selectedTagId: null });
    }
    await get().loadNotes();
    await get().selectNote(created.id);
    await get().loadFolders();
    return created;
  },

  async updateNote(id, patch) {
    if (!api()) return;
    set({ saveStatus: 'saving' });
    try {
      const updated = await api().notes.update({ id, ...patch });
      set((s) => ({
        activeNote: s.activeNote?.id === id ? updated : s.activeNote,
        notes: s.notes.map((n) => (n.id === id ? updated : n)),
        saveStatus: 'saved',
        lastSavedAt: new Date().toISOString()
      }));
      if (patch.isPinned !== undefined || patch.isFavorite !== undefined || patch.isArchived !== undefined || patch.folderId !== undefined) {
        await get().loadNotes();
        await get().loadFolders();
      }
      await get().refreshSyncStatus();
    } catch (err) {
      set({ saveStatus: 'error' });
      get().showToast(`Save failed: ${err.message}`, 'error');
    }
  },

  async softDeleteNote(id) {
    if (!api()) return;
    await api().notes.softDelete(id);
    await get().loadNotes();
    await get().loadFolders();
    get().showToast('Moved to Recently Deleted');
  },

  async restoreNote(id) {
    if (!api()) return;
    await api().notes.restore(id);
    await get().loadNotes();
    await get().loadFolders();
    get().showToast('Note restored');
  },

  async permanentDeleteNote(id) {
    if (!api()) return;
    await api().notes.permanentDelete(id);
    await get().loadNotes();
    await get().loadFolders();
    get().showToast('Note permanently deleted');
  },

  async emptyTrash() {
    if (!api()) return;
    await api().notes.emptyTrash();
    await get().loadNotes();
    get().showToast('Trash emptied');
  },

  async createFolder(name, parentId = null) {
    if (!api()) return;
    await api().folders.create({ name, parentId });
    await get().loadFolders();
  },

  async renameFolder(id, name) {
    if (!api()) return;
    await api().folders.rename({ id, name });
    await get().loadFolders();
  },

  async deleteFolder(id) {
    if (!api()) return;
    await api().folders.delete(id);
    if (get().selectedFolderId === id) {
      set({ collection: 'all', selectedFolderId: null });
    }
    await get().loadFolders();
    await get().loadNotes();
  },

  async createTag(name, color) {
    if (!api()) return null;
    const tag = await api().tags.create({ name, color });
    await get().loadTags();
    return tag;
  },

  async deleteTag(id) {
    if (!api()) return;
    await api().tags.delete(id);
    if (get().selectedTagId === id) {
      set({ collection: 'all', selectedTagId: null });
    }
    await get().loadTags();
    await get().loadNotes();
  },

  async setNoteTags(noteId, tagIds) {
    if (!api()) return;
    await api().tags.setForNote({ noteId, tagIds });
    await get().loadNotes();
    await get().loadTags();
    if (get().activeNote?.id === noteId) {
      const refreshed = await api().notes.get(noteId);
      set({ activeNote: refreshed });
    }
  },

  async refreshSyncStatus() {
    if (!api()) return;
    const syncStatus = await api().sync.getStatus();
    set({ syncStatus });
  },

  async triggerSync({ silent = false } = {}) {
    if (!api()) return;
    if (get().syncStatus.isSyncing) return;
    set((s) => ({ syncStatus: { ...s.syncStatus, isSyncing: true } }));
    try {
      const res = await api().sync.now();
      await get().loadFolders();
      await get().loadNotes();
      await get().loadWhiteboards();
      await get().refreshSyncStatus();
      if (res.conflictsCreated > 0) {
        get().showToast(`Sync complete (${res.conflictsCreated} conflict copy created)`, 'warning');
      } else if (!res.skipped && !silent) {
        get().showToast('Synced with cloud');
      }
    } catch (err) {
      await get().refreshSyncStatus();
      if (!silent) {
        get().showToast(`Sync error: ${err.message}`, 'error');
      }
    }
  },

  setShowFormatBar: (val) => set({ showFormatBar: val }),
  setFindOpen: (val) => set({ findOpen: val }),
  openSettings: (tab = 'appearance') => set({ settingsOpen: true, settingsTab: tab }),
  closeSettings: () => set({ settingsOpen: false })
}));
