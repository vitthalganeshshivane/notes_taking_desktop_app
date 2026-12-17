const STORAGE_KEY = 'notes_browser_preview_v1';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const now = new Date().toISOString();
  const folderId = 'folder-getting-started';
  const welcomeDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Welcome to ' },
          { type: 'text', marks: [{ type: 'bold' }], text: 'Notes' },
          { type: 'text', text: ' — running in standalone frontend preview mode (localStorage).' }
        ]
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Key Capabilities' }]
      },
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Switch between Liquid Glass & Sequoia Classic themes' }] }]
          },
          {
            type: 'taskItem',
            attrs: { checked: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rich-text editing with Tiptap 3, checklists, tables, and BubbleMenu' }] }]
          }
        ]
      }
    ]
  };

  const initial = {
    preferences: {
      designLanguage: 'liquid-glass',
      appearance: 'light',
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
    folders: [{ id: folderId, name: 'Getting Started', parent_id: null, sort_order: 0, created_at: now, updated_at: now }],
    tags: [{ id: 'tag-design', name: 'design', color: '#007AFF', created_at: now, updated_at: now }],
    whiteboards: [
      {
        id: 'wb-welcome',
        title: 'Architecture Whiteboard',
        scene_json: JSON.stringify({ elements: [], appState: {}, files: {} }),
        is_pinned: false,
        is_favorite: false,
        created_at: now,
        updated_at: now,
        deleted_at: null
      }
    ],
    notes: [
      {
        id: 'note-welcome',
        title: 'Welcome to Notes',
        content_json: JSON.stringify(welcomeDoc),
        content_text: 'Welcome to Notes — running in standalone frontend preview mode (localStorage).',
        folder_id: folderId,
        is_pinned: true,
        is_favorite: false,
        is_archived: false,
        is_conflict_copy: false,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        tags: [{ id: 'tag-design', name: 'design', color: '#007AFF' }]
      }
    ]
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function installBrowserFallbackAPI() {
  if (typeof window === 'undefined' || window.electronAPI) return;

  window.electronAPI = {
    window: {
      minimize: async () => {},
      maximize: async () => false,
      close: async () => {},
      isMaximized: async () => false,
      getPlatform: async () => 'darwin',
      onMaximizedChange: () => () => {}
    },
    shell: {
      openExternal: async (url) => window.open(url, '_blank', 'noopener,noreferrer')
    },
    notes: {
      list: async ({ collection = 'all', folderId = null, tagId = null, search = '', sortBy = 'updated_at', sortOrder = 'desc' } = {}) => {
        const s = loadState();
        const active = s.notes.filter((n) => !n.deleted_at && !n.is_archived);
        const counts = {
          all: active.length,
          favorites: active.filter((n) => n.is_favorite).length,
          pinned: active.filter((n) => n.is_pinned).length,
          archived: s.notes.filter((n) => !n.deleted_at && n.is_archived).length,
          trash: s.notes.filter((n) => Boolean(n.deleted_at)).length
        };

        let list = s.notes.filter((n) => {
          if (collection === 'trash') return Boolean(n.deleted_at);
          if (n.deleted_at) return false;
          if (collection === 'archived') return n.is_archived;
          if (n.is_archived) return false;
          if (collection === 'favorites') return n.is_favorite;
          if (collection === 'pinned') return n.is_pinned;
          if (collection === 'folder') return n.folder_id === folderId;
          if (collection === 'tag') return (n.tags || []).some((t) => t.id === tagId);
          return true;
        });

        if (search.trim()) {
          const q = search.trim().toLowerCase();
          list = list.filter((n) => (n.title || '').toLowerCase().includes(q) || (n.content_text || '').toLowerCase().includes(q));
        }

        list.sort((a, b) => {
          if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
          const va = a[sortBy] || '';
          const vb = b[sortBy] || '';
          return sortOrder === 'asc' ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
        });

        return { notes: list, counts };
      },
      get: async (id) => loadState().notes.find((n) => n.id === id) || null,
      create: async ({ title = '', folderId = null } = {}) => {
        const s = loadState();
        const now = new Date().toISOString();
        const note = {
          id: crypto.randomUUID(),
          title,
          content_json: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
          content_text: '',
          folder_id: folderId,
          is_pinned: false,
          is_favorite: false,
          is_archived: false,
          is_conflict_copy: false,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          tags: []
        };
        s.notes.unshift(note);
        saveState(s);
        return note;
      },
      update: async ({ id, ...patch }) => {
        const s = loadState();
        const note = s.notes.find((n) => n.id === id);
        if (!note) throw new Error('Note not found');
        if (patch.title !== undefined) note.title = patch.title;
        if (patch.contentJson !== undefined) note.content_json = patch.contentJson;
        if (patch.contentText !== undefined) note.content_text = patch.contentText;
        if (patch.folderId !== undefined) note.folder_id = patch.folderId;
        if (patch.isPinned !== undefined) note.is_pinned = patch.isPinned;
        if (patch.isFavorite !== undefined) note.is_favorite = patch.isFavorite;
        if (patch.isArchived !== undefined) note.is_archived = patch.isArchived;
        note.updated_at = new Date().toISOString();
        saveState(s);
        return note;
      },
      softDelete: async (id) => {
        const s = loadState();
        const n = s.notes.find((x) => x.id === id);
        if (n) n.deleted_at = new Date().toISOString();
        saveState(s);
        return n;
      },
      restore: async (id) => {
        const s = loadState();
        const n = s.notes.find((x) => x.id === id);
        if (n) n.deleted_at = null;
        saveState(s);
        return n;
      },
      permanentDelete: async (id) => {
        const s = loadState();
        s.notes = s.notes.filter((x) => x.id !== id);
        saveState(s);
        return true;
      },
      emptyTrash: async () => {
        const s = loadState();
        s.notes = s.notes.filter((x) => !x.deleted_at);
        saveState(s);
        return 0;
      },
      exportMarkdown: async ({ title, markdown }) => {
        const blob = new Blob([markdown || ''], { type: 'text/markdown' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${title || 'note'}.md`;
        a.click();
        return { canceled: false };
      },
      importMarkdown: async () => ({ canceled: true })
    },
    whiteboards: {
      list: async ({ search = '' } = {}) => {
        const s = loadState();
        const list = (s.whiteboards || []).filter((w) => !w.deleted_at);
        if (!search.trim()) return list;
        const q = search.trim().toLowerCase();
        return list.filter((w) => (w.title || '').toLowerCase().includes(q));
      },
      get: async (id) => (loadState().whiteboards || []).find((w) => w.id === id) || null,
      create: async ({ title = 'Untitled Whiteboard' } = {}) => {
        const s = loadState();
        s.whiteboards = s.whiteboards || [];
        const now = new Date().toISOString();
        const wb = {
          id: crypto.randomUUID(),
          title,
          scene_json: JSON.stringify({ elements: [], appState: {}, files: {} }),
          is_pinned: false,
          is_favorite: false,
          created_at: now,
          updated_at: now,
          deleted_at: null
        };
        s.whiteboards.unshift(wb);
        saveState(s);
        return wb;
      },
      update: async ({ id, ...patch }) => {
        const s = loadState();
        const wb = (s.whiteboards || []).find((w) => w.id === id);
        if (!wb) throw new Error('Whiteboard not found');
        if (patch.title !== undefined) wb.title = patch.title;
        if (patch.sceneJson !== undefined) wb.scene_json = patch.sceneJson;
        if (patch.isPinned !== undefined) wb.is_pinned = patch.isPinned;
        if (patch.isFavorite !== undefined) wb.is_favorite = patch.isFavorite;
        wb.updated_at = new Date().toISOString();
        saveState(s);
        return wb;
      },
      softDelete: async (id) => {
        const s = loadState();
        const wb = (s.whiteboards || []).find((w) => w.id === id);
        if (wb) wb.deleted_at = new Date().toISOString();
        saveState(s);
        return wb;
      }
    },
    folders: {
      list: async () => {
        const s = loadState();
        return s.folders.map((f) => ({
          ...f,
          note_count: s.notes.filter((n) => n.folder_id === f.id && !n.deleted_at && !n.is_archived).length
        }));
      },
      create: async ({ name, parentId = null }) => {
        const s = loadState();
        const now = new Date().toISOString();
        const folder = { id: crypto.randomUUID(), name, parent_id: parentId, sort_order: 0, created_at: now, updated_at: now };
        s.folders.push(folder);
        saveState(s);
        return folder;
      },
      rename: async ({ id, name }) => {
        const s = loadState();
        const f = s.folders.find((x) => x.id === id);
        if (f) f.name = name;
        saveState(s);
        return f;
      },
      move: async ({ id, parentId }) => {
        const s = loadState();
        const f = s.folders.find((x) => x.id === id);
        if (f) f.parent_id = parentId;
        saveState(s);
        return f;
      },
      delete: async (id) => {
        const s = loadState();
        s.notes.forEach((n) => {
          if (n.folder_id === id) n.folder_id = null;
        });
        s.folders = s.folders.filter((f) => f.id !== id);
        saveState(s);
        return true;
      }
    },
    tags: {
      list: async () => {
        const s = loadState();
        return s.tags.map((t) => ({
          ...t,
          note_count: s.notes.filter((n) => !n.deleted_at && (n.tags || []).some((nt) => nt.id === t.id)).length
        }));
      },
      create: async ({ name, color = '#007AFF' }) => {
        const s = loadState();
        const existing = s.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing;
        const tag = { id: crypto.randomUUID(), name, color, created_at: new Date().toISOString() };
        s.tags.push(tag);
        saveState(s);
        return tag;
      },
      delete: async (id) => {
        const s = loadState();
        s.tags = s.tags.filter((t) => t.id !== id);
        s.notes.forEach((n) => {
          n.tags = (n.tags || []).filter((t) => t.id !== id);
        });
        saveState(s);
        return true;
      },
      setForNote: async ({ noteId, tagIds }) => {
        const s = loadState();
        const note = s.notes.find((n) => n.id === noteId);
        if (note) {
          note.tags = s.tags.filter((t) => tagIds.includes(t.id));
          saveState(s);
          return note.tags;
        }
        return [];
      }
    },
    attachments: {
      saveImage: async () => ({ canceled: true }),
      listForNote: async () => []
    },
    preferences: {
      getAll: async () => loadState().preferences,
      set: async ({ key, value }) => {
        const s = loadState();
        s.preferences[key] = value;
        saveState(s);
        return s.preferences;
      }
    },
    backups: {
      list: async () => [],
      create: async () => ({}),
      restore: async () => ({}),
      exportWorkspace: async () => ({ canceled: true }),
      importWorkspace: async () => ({ canceled: true })
    },
    sync: {
      getStatus: async () => ({
        connected: false,
        account: null,
        pending: { unsyncedNotes: loadState().notes.length, unsyncedFolders: loadState().folders.length, queuedCount: 0 },
        conflictCount: 0,
        isSyncing: false,
        lastError: null,
        secureStorageAvailable: false
      }),
      getConflicts: async () => []
    },
    onMenuCommand: () => () => {}
  };
}
