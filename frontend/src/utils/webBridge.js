import { scrypt } from 'scrypt-js';

const DEFAULT_SERVER_URL = 'https://notestakingdesktopapp.vercel.app';
const SESSION_KEY = 'notes_web_session_v1';

const DEFAULT_PREFS = {
  designLanguage: 'liquid-glass',
  appearance: 'light',
  sidebarWidth: 240,
  notesListWidth: 280,
  sidebarCollapsed: false,
  notesListCollapsed: false,
  autoSyncIntervalMinutes: 0,
  syncServerUrl: DEFAULT_SERVER_URL
};

// --- WebCrypto AES-256-GCM + scrypt (100% compatible with Node & Rust vault format) ---
function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveKek(password, saltHex) {
  const enc = new TextEncoder();
  const keyBytes = await scrypt(enc.encode(password), enc.encode(saltHex), 16384, 8, 1, 32);
  return await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function importRawAesKey(keyBytes) {
  return await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function aesGcmEncrypt(cryptoKey, plaintext) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, cryptoKey, enc.encode(plaintext));
  const all = new Uint8Array(cipherBuf);
  const ct = all.slice(0, all.length - 16);
  const tag = all.slice(all.length - 16);
  return JSON.stringify({
    v: 1,
    iv: bytesToHex(iv),
    tag: bytesToHex(tag),
    ct: bytesToHex(ct)
  });
}

async function aesGcmDecrypt(cryptoKey, payloadJson) {
  const parsed = JSON.parse(payloadJson);
  if (parsed?.v !== 1) throw new Error('Unsupported encrypted payload version');
  const iv = hexToBytes(parsed.iv);
  const ct = hexToBytes(parsed.ct);
  const tag = hexToBytes(parsed.tag);
  const combined = new Uint8Array(ct.length + tag.length);
  combined.set(ct, 0);
  combined.set(tag, ct.length);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, cryptoKey, combined);
  return new TextDecoder().decode(plainBuf);
}

// --- Browser File Helpers ---
function triggerDownload(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(sess) {
  if (!sess) {
    localStorage.removeItem(SESSION_KEY);
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(sess));
  }
  window.dispatchEvent(new CustomEvent('notes-web:auth-changed', { detail: Boolean(sess?.accessToken) }));
}

export function getWebSession() {
  return loadSession();
}

export function installWebBridgeAPI() {
  const state = {
    folders: [],
    notes: [],
    whiteboards: [],
    tags: [],
    noteTags: {},
    preferences: { ...DEFAULT_PREFS },
    cursor: 0,
    isSyncing: false,
    lastError: null,
    vaultConfigured: false,
    vaultMeta: null,
    unlockedDekBytes: null,
    unlockedCryptoKey: null,
    hydrated: false
  };

  async function apiFetch(endpoint, { method = 'GET', body, token, serverUrl } = {}) {
    const sess = loadSession();
    const base = (serverUrl || sess?.serverUrl || DEFAULT_SERVER_URL).replace(/\/+$/, '');
    const headers = { 'Content-Type': 'application/json' };
    const tok = token ?? sess?.accessToken;
    if (tok) headers.Authorization = `Bearer ${tok}`;

    const res = await fetch(`${base}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function withAuth(endpoint, options = {}) {
    const sess = loadSession();
    if (!sess?.accessToken) throw new Error('Not signed in');
    try {
      return await apiFetch(endpoint, { ...options, token: sess.accessToken });
    } catch (err) {
      if (err.status === 401 && sess.refreshToken) {
        const refreshed = await apiFetch('/api/auth/refresh', {
          method: 'POST',
          body: { refreshToken: sess.refreshToken },
          token: ''
        });
        saveSession({ ...sess, accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken });
        return await apiFetch(endpoint, { ...options, token: refreshed.accessToken });
      }
      throw err;
    }
  }

  function mapRemoteFolder(doc) {
    return {
      id: String(doc._id),
      name: doc.name || 'Untitled Folder',
      parent_id: doc.parentId || null,
      sort_order: Number(doc.sortOrder || 0),
      created_at: doc.createdAt || new Date().toISOString(),
      updated_at: doc.updatedAt || new Date().toISOString(),
      deleted_at: doc.deletedAt || null,
      cloud_revision: Number(doc.revision || 1)
    };
  }

  function mapRemoteNote(doc) {
    return {
      id: String(doc._id),
      title: doc.title || '',
      content_json: doc.contentJson || '{"type":"doc","content":[{"type":"paragraph"}]}',
      content_text: doc.contentText || '',
      folder_id: doc.folderId || null,
      is_pinned: Boolean(doc.isPinned),
      is_favorite: Boolean(doc.isFavorite),
      is_archived: Boolean(doc.isArchived),
      is_encrypted: Boolean(doc.isEncrypted),
      is_conflict_copy: false,
      conflict_of_id: null,
      created_at: doc.createdAt || new Date().toISOString(),
      updated_at: doc.updatedAt || new Date().toISOString(),
      deleted_at: doc.deletedAt || null,
      cloud_revision: Number(doc.revision || 1)
    };
  }

  function mapRemoteWhiteboard(doc) {
    return {
      id: String(doc._id),
      title: doc.title || 'Untitled Whiteboard',
      scene_json: doc.sceneJson || '{"elements":[],"appState":{},"files":{}}',
      is_pinned: Boolean(doc.isPinned),
      is_favorite: Boolean(doc.isFavorite),
      is_encrypted: Boolean(doc.isEncrypted),
      created_at: doc.createdAt || new Date().toISOString(),
      updated_at: doc.updatedAt || new Date().toISOString(),
      deleted_at: doc.deletedAt || null,
      cloud_revision: Number(doc.revision || 1)
    };
  }

  function upsertInList(list, item) {
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
  }

  async function pullAllFromCursor(fromCursor = 0) {
    let cursor = fromCursor;
    let hasMore = true;
    while (hasMore) {
      const res = await withAuth(`/api/sync/pull?cursor=${cursor}&limit=200`);
      for (const ch of res.changes || []) {
        if (!ch?.doc?._id) continue;
        if (ch.entityType === 'folder') upsertInList(state.folders, mapRemoteFolder(ch.doc));
        if (ch.entityType === 'note') upsertInList(state.notes, mapRemoteNote(ch.doc));
        if (ch.entityType === 'whiteboard') upsertInList(state.whiteboards, mapRemoteWhiteboard(ch.doc));
      }
      cursor = res.nextCursor ?? cursor;
      hasMore = Boolean(res.hasMore);
    }
    state.cursor = cursor;
  }

  async function ensureHydrated() {
    if (state.hydrated) return;
    const sess = loadSession();
    if (!sess?.accessToken) return;
    state.folders = [];
    state.notes = [];
    state.whiteboards = [];
    await pullAllFromCursor(0);
    try {
      const meta = await withAuth('/api/web/meta');
      state.preferences = { ...DEFAULT_PREFS, ...(meta.preferences || {}) };
      state.tags = Array.isArray(meta.tags) ? meta.tags : [];
      state.noteTags = meta.noteTags || {};
    } catch {
      // fallback
    }
    try {
      const vMeta = await withAuth('/api/vault/metadata');
      state.vaultConfigured = Boolean(vMeta.configured);
      state.vaultMeta = vMeta.vault || null;
    } catch {
      state.vaultConfigured = false;
    }
    state.hydrated = true;
  }

  async function pushEntity(entityType, entity) {
    const res = await withAuth('/api/sync/push', {
      method: 'POST',
      body: {
        items: [
          {
            queueId: Date.now(),
            entityType,
            entityId: entity.id,
            operation: 'upsert',
            idempotencyKey: crypto.randomUUID(),
            payload: entity
          }
        ]
      }
    });
    const itemRes = res.results?.[0];
    if (itemRes?.status === 'accepted' && itemRes.revision) {
      entity.cloud_revision = itemRes.revision;
    } else if (itemRes?.status === 'conflict' && itemRes.serverDoc) {
      if (entityType === 'note') upsertInList(state.notes, mapRemoteNote(itemRes.serverDoc));
      if (entityType === 'folder') upsertInList(state.folders, mapRemoteFolder(itemRes.serverDoc));
      if (entityType === 'whiteboard') upsertInList(state.whiteboards, mapRemoteWhiteboard(itemRes.serverDoc));
    }
    return entity;
  }

  function attachTags(note) {
    const tagIds = state.noteTags[note.id] || [];
    const tags = state.tags.filter((t) => !t.deleted_at && tagIds.includes(t.id));
    return { ...note, tags };
  }

  async function resolveNoteView(note) {
    const withTags = attachTags(note);
    if (!withTags.is_encrypted) return withTags;
    if (!state.unlockedCryptoKey) {
      return { ...withTags, locked: true, content_json: '{"type":"doc","content":[{"type":"paragraph"}]}', content_text: '[Encrypted Note]' };
    }
    try {
      const plain = await aesGcmDecrypt(state.unlockedCryptoKey, withTags.content_json);
      return { ...withTags, locked: false, content_json: plain };
    } catch {
      return { ...withTags, locked: true, content_json: '{"type":"doc","content":[{"type":"paragraph"}]}', content_text: '[Encrypted Note]' };
    }
  }

  async function resolveWhiteboardView(wb) {
    if (!wb.is_encrypted) return wb;
    if (!state.unlockedCryptoKey) {
      return { ...wb, locked: true, scene_json: '{"elements":[],"appState":{},"files":{}}' };
    }
    try {
      const plain = await aesGcmDecrypt(state.unlockedCryptoKey, wb.scene_json);
      return { ...wb, locked: false, scene_json: plain };
    } catch {
      return { ...wb, locked: true, scene_json: '{"elements":[],"appState":{},"files":{}}' };
    }
  }

  const api = {
    window: {
      minimize: async () => {},
      maximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
      getPlatform: async () => 'web',
      onMaximizedChange: () => () => {}
    },
    shell: {
      openExternal: async (url) => {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    notes: {
      list: async (filter = {}) => {
        await ensureHydrated();
        const collection = filter.collection || 'all';
        const search = (filter.search || '').trim().toLowerCase();
        const sortBy = filter.sortBy || 'updated_at';
        const sortDir = filter.sortDir === 'asc' ? 1 : -1;

        const base = state.notes.map(attachTags);
        const filtered = base.filter((n) => {
          if (collection === 'trash') {
            if (!n.deleted_at) return false;
          } else {
            if (n.deleted_at) return false;
            if (collection === 'archived' && !n.is_archived) return false;
            if (collection !== 'archived' && n.is_archived) return false;
            if (collection === 'favorites' && !n.is_favorite) return false;
            if (collection === 'pinned' && !n.is_pinned) return false;
            if (collection === 'folder' && filter.folderId && n.folder_id !== filter.folderId) return false;
            if (collection === 'tag' && filter.tagId && !n.tags.some((t) => t.id === filter.tagId)) return false;
          }
          if (search) {
            const hay = `${n.title || ''} ${n.content_text || ''}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        filtered.sort((a, b) => {
          if (collection !== 'trash' && a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
          const va = a[sortBy] || '';
          const vb = b[sortBy] || '';
          return va < vb ? -1 * sortDir : va > vb ? 1 * sortDir : 0;
        });

        const counts = {
          all: base.filter((n) => !n.deleted_at && !n.is_archived).length,
          recent: base.filter((n) => !n.deleted_at && !n.is_archived).length,
          favorites: base.filter((n) => !n.deleted_at && !n.is_archived && n.is_favorite).length,
          pinned: base.filter((n) => !n.deleted_at && !n.is_archived && n.is_pinned).length,
          archived: base.filter((n) => !n.deleted_at && n.is_archived).length,
          trash: base.filter((n) => Boolean(n.deleted_at)).length
        };

        return { notes: filtered, counts };
      },
      get: async (id) => {
        await ensureHydrated();
        const note = state.notes.find((n) => n.id === id);
        if (!note) throw new Error('Note not found');
        return await resolveNoteView(note);
      },
      create: async (payload = {}) => {
        await ensureHydrated();
        const now = new Date().toISOString();
        const note = {
          id: crypto.randomUUID(),
          title: payload.title ?? '',
          content_json: payload.contentJson || '{"type":"doc","content":[{"type":"paragraph"}]}',
          content_text: payload.contentText || '',
          folder_id: payload.folderId || null,
          is_pinned: false,
          is_favorite: false,
          is_archived: false,
          is_encrypted: false,
          is_conflict_copy: false,
          conflict_of_id: null,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          cloud_revision: 0
        };
        state.notes.unshift(note);
        await pushEntity('note', note);
        return attachTags(note);
      },
      update: async (payload) => {
        await ensureHydrated();
        const note = state.notes.find((n) => n.id === payload.id);
        if (!note) throw new Error('Note not found');
        if (payload.title !== undefined) note.title = payload.title;
        if (payload.contentJson !== undefined) {
          if (note.is_encrypted && payload.isEncrypted !== false) {
            if (!state.unlockedCryptoKey) throw new Error('Unlock vault to edit encrypted note');
            note.content_json = await aesGcmEncrypt(state.unlockedCryptoKey, payload.contentJson);
            note.content_text = '[Encrypted Note]';
          } else {
            note.content_json = payload.contentJson;
          }
        }
        if (payload.contentText !== undefined && !note.is_encrypted) note.content_text = payload.contentText;
        if (payload.folderId !== undefined) note.folder_id = payload.folderId;
        if (payload.isPinned !== undefined) note.is_pinned = Boolean(payload.isPinned);
        if (payload.isFavorite !== undefined) note.is_favorite = Boolean(payload.isFavorite);
        if (payload.isArchived !== undefined) note.is_archived = Boolean(payload.isArchived);
        if (payload.isEncrypted !== undefined) note.is_encrypted = Boolean(payload.isEncrypted);
        note.updated_at = new Date().toISOString();
        await pushEntity('note', note);
        return await resolveNoteView(note);
      },
      softDelete: async (id) => {
        await ensureHydrated();
        const note = state.notes.find((n) => n.id === id);
        if (!note) throw new Error('Note not found');
        note.deleted_at = new Date().toISOString();
        note.updated_at = note.deleted_at;
        await pushEntity('note', note);
        return attachTags(note);
      },
      restore: async (id) => {
        await ensureHydrated();
        const note = state.notes.find((n) => n.id === id);
        if (!note) throw new Error('Note not found');
        note.deleted_at = null;
        note.updated_at = new Date().toISOString();
        await pushEntity('note', note);
        return attachTags(note);
      },
      permanentDelete: async (id) => {
        await ensureHydrated();
        const note = state.notes.find((n) => n.id === id);
        if (note) {
          note.deleted_at = note.deleted_at || new Date().toISOString();
          await pushEntity('note', note);
          state.notes = state.notes.filter((n) => n.id !== id);
        }
        return true;
      },
      emptyTrash: async () => {
        await ensureHydrated();
        const trashed = state.notes.filter((n) => Boolean(n.deleted_at));
        state.notes = state.notes.filter((n) => !n.deleted_at);
        return trashed.length;
      },
      exportMarkdown: async ({ title, markdown }) => {
        const safe = (title || 'note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
        triggerDownload(`${safe}.md`, markdown || '', 'text/markdown;charset=utf-8');
        return { canceled: false };
      },
      exportDocx: async ({ title, blob }) => {
        const safe = (title || 'note').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safe}.docx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { canceled: false };
      },
      importMarkdown: async (folderId) => {
        const file = await pickFile('.md,.markdown,.txt');
        if (!file) return { canceled: true };
        const text = await file.text();
        const lines = text.split(/\r?\n/);
        let title = file.name.replace(/\.(md|markdown|txt)$/i, '');
        if (lines[0]?.startsWith('# ')) {
          title = lines.shift().slice(2).trim();
        }
        const body = lines.join('\n').trim();
        const contentJson = JSON.stringify({
          type: 'doc',
          content: body
            ? body.split(/\n\n+/).map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] }))
            : [{ type: 'paragraph' }]
        });
        const note = await api.notes.create({ title, contentJson, contentText: body, folderId });
        return { canceled: false, note };
      }
    },
    whiteboards: {
      list: async (filter = {}) => {
        await ensureHydrated();
        const search = (filter.search || '').trim().toLowerCase();
        return state.whiteboards
          .filter((w) => !w.deleted_at && (!search || (w.title || '').toLowerCase().includes(search)))
          .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
      },
      get: async (id) => {
        await ensureHydrated();
        const wb = state.whiteboards.find((w) => w.id === id);
        if (!wb) throw new Error('Whiteboard not found');
        return await resolveWhiteboardView(wb);
      },
      create: async (payload = {}) => {
        await ensureHydrated();
        const now = new Date().toISOString();
        const wb = {
          id: crypto.randomUUID(),
          title: payload.title || 'Untitled Whiteboard',
          scene_json: payload.sceneJson || '{"elements":[],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}',
          is_pinned: false,
          is_favorite: false,
          is_encrypted: false,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          cloud_revision: 0
        };
        state.whiteboards.unshift(wb);
        await pushEntity('whiteboard', wb);
        return wb;
      },
      update: async (payload) => {
        await ensureHydrated();
        const wb = state.whiteboards.find((w) => w.id === payload.id);
        if (!wb) throw new Error('Whiteboard not found');
        if (payload.title !== undefined) wb.title = payload.title;
        if (payload.sceneJson !== undefined) {
          if (wb.is_encrypted && payload.isEncrypted !== false) {
            if (!state.unlockedCryptoKey) throw new Error('Unlock vault to edit encrypted whiteboard');
            wb.scene_json = await aesGcmEncrypt(state.unlockedCryptoKey, payload.sceneJson);
          } else {
            wb.scene_json = payload.sceneJson;
          }
        }
        if (payload.isPinned !== undefined) wb.is_pinned = Boolean(payload.isPinned);
        if (payload.isFavorite !== undefined) wb.is_favorite = Boolean(payload.isFavorite);
        if (payload.isEncrypted !== undefined) wb.is_encrypted = Boolean(payload.isEncrypted);
        wb.updated_at = new Date().toISOString();
        await pushEntity('whiteboard', wb);
        return await resolveWhiteboardView(wb);
      },
      softDelete: async (id) => {
        await ensureHydrated();
        const wb = state.whiteboards.find((w) => w.id === id);
        if (!wb) throw new Error('Whiteboard not found');
        wb.deleted_at = new Date().toISOString();
        wb.updated_at = wb.deleted_at;
        await pushEntity('whiteboard', wb);
        return wb;
      },
      restore: async (id) => {
        await ensureHydrated();
        const wb = state.whiteboards.find((w) => w.id === id);
        if (!wb) throw new Error('Whiteboard not found');
        wb.deleted_at = null;
        wb.updated_at = new Date().toISOString();
        await pushEntity('whiteboard', wb);
        return wb;
      },
      permanentDelete: async (id) => {
        await ensureHydrated();
        state.whiteboards = state.whiteboards.filter((w) => w.id !== id);
        return true;
      }
    },
    folders: {
      list: async () => {
        await ensureHydrated();
        return state.folders
          .filter((f) => !f.deleted_at)
          .map((f) => ({
            ...f,
            note_count: state.notes.filter((n) => !n.deleted_at && !n.is_archived && n.folder_id === f.id).length
          }))
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      },
      create: async ({ name, parentId = null }) => {
        await ensureHydrated();
        const now = new Date().toISOString();
        const folder = {
          id: crypto.randomUUID(),
          name: (name || 'New Folder').trim(),
          parent_id: parentId,
          sort_order: 0,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          cloud_revision: 0
        };
        state.folders.push(folder);
        await pushEntity('folder', folder);
        return folder;
      },
      rename: async ({ id, name }) => {
        await ensureHydrated();
        const f = state.folders.find((x) => x.id === id);
        if (!f) throw new Error('Folder not found');
        f.name = name.trim();
        f.updated_at = new Date().toISOString();
        await pushEntity('folder', f);
        return f;
      },
      move: async ({ id, parentId = null }) => {
        await ensureHydrated();
        const f = state.folders.find((x) => x.id === id);
        if (!f) throw new Error('Folder not found');
        f.parent_id = parentId;
        f.updated_at = new Date().toISOString();
        await pushEntity('folder', f);
        return f;
      },
      delete: async (id) => {
        await ensureHydrated();
        const f = state.folders.find((x) => x.id === id);
        if (!f) return true;
        f.deleted_at = new Date().toISOString();
        f.updated_at = f.deleted_at;
        for (const n of state.notes) {
          if (n.folder_id === id) {
            n.folder_id = null;
            n.updated_at = f.deleted_at;
            await pushEntity('note', n);
          }
        }
        await pushEntity('folder', f);
        return true;
      }
    },
    tags: {
      list: async () => {
        await ensureHydrated();
        return state.tags.filter((t) => !t.deleted_at);
      },
      create: async ({ name, color = '#007AFF' }) => {
        await ensureHydrated();
        const clean = name.trim();
        const existing = state.tags.find((t) => !t.deleted_at && t.name.toLowerCase() === clean.toLowerCase());
        if (existing) return existing;
        const tag = { id: crypto.randomUUID(), name: clean, color, created_at: new Date().toISOString() };
        state.tags.push(tag);
        await withAuth('/api/web/meta', { method: 'PUT', body: { tags: state.tags } }).catch(() => {});
        return tag;
      },
      delete: async (id) => {
        await ensureHydrated();
        state.tags = state.tags.filter((t) => t.id !== id);
        await withAuth('/api/web/meta', { method: 'PUT', body: { tags: state.tags } }).catch(() => {});
        return true;
      },
      setForNote: async ({ noteId, tagIds }) => {
        await ensureHydrated();
        state.noteTags[noteId] = tagIds;
        await withAuth('/api/web/meta', { method: 'PUT', body: { noteTags: state.noteTags } }).catch(() => {});
        return state.tags.filter((t) => !t.deleted_at && tagIds.includes(t.id));
      }
    },
    attachments: {
      saveImage: async () => {
        const file = await pickFile('image/*');
        if (!file) return { canceled: true };
        if (file.size > 4 * 1024 * 1024) throw new Error('Image exceeds 4MB web limit');
        const src = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        return { canceled: false, id: crypto.randomUUID(), filename: file.name, src, sizeBytes: file.size };
      },
      listForNote: async () => []
    },
    preferences: {
      getAll: async () => {
        await ensureHydrated();
        return { ...state.preferences };
      },
      set: async (key, value) => {
        state.preferences[key] = value;
        if (loadSession()?.accessToken) {
          await withAuth('/api/web/meta', { method: 'PUT', body: { preferences: state.preferences } }).catch(() => {});
        }
        return { ...state.preferences };
      }
    },
    backups: {
      list: async () => [],
      create: async () => {
        await api.backups.exportWorkspace();
        return { id: crypto.randomUUID(), created_at: new Date().toISOString() };
      },
      restore: async () => ({ restored: false }),
      exportWorkspace: async () => {
        await ensureHydrated();
        const payload = JSON.stringify(
          { version: 1, exportedAt: new Date().toISOString(), folders: state.folders, notes: state.notes },
          null,
          2
        );
        triggerDownload(`notes-workspace-${new Date().toISOString().slice(0, 10)}.json`, payload, 'application/json');
        return { canceled: false, noteCount: state.notes.length };
      },
      importWorkspace: async () => {
        const file = await pickFile('.json');
        if (!file) return { canceled: true };
        const data = JSON.parse(await file.text());
        let importedNotes = 0;
        for (const n of data.notes || []) {
          if (!state.notes.some((x) => x.id === n.id)) {
            await api.notes.create({
              title: n.title || '',
              contentJson: n.content_json,
              contentText: n.content_text || '',
              folderId: n.folder_id || null
            });
            importedNotes++;
          }
        }
        return { canceled: false, importedNotes, importedFolders: 0 };
      }
    },
    sync: {
      getStatus: async () => {
        const sess = loadSession();
        return {
          connected: Boolean(sess?.accessToken),
          account: sess?.user
            ? {
                user_id: sess.user.id,
                email: sess.user.email,
                display_name: sess.user.displayName || '',
                server_url: sess.serverUrl || DEFAULT_SERVER_URL,
                last_sync_cursor: state.cursor
              }
            : null,
          pending: { unsyncedNotes: 0, unsyncedFolders: 0, unsyncedWhiteboards: 0, queuedCount: 0 },
          conflictCount: 0,
          isSyncing: state.isSyncing,
          lastError: state.lastError,
          secureStorageAvailable: true
        };
      },
      signup: async ({ serverUrl, email, password, displayName }) => {
        const base = serverUrl || DEFAULT_SERVER_URL;
        const data = await apiFetch('/api/auth/signup', {
          method: 'POST',
          body: { email, password, displayName },
          serverUrl: base,
          token: ''
        });
        saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user, serverUrl: base });
        state.hydrated = false;
        await ensureHydrated();
        return { user: data.user, enqueued: 0, syncResult: { ok: true } };
      },
      login: async ({ serverUrl, email, password }) => {
        const base = serverUrl || DEFAULT_SERVER_URL;
        const data = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: { email, password },
          serverUrl: base,
          token: ''
        });
        saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, user: data.user, serverUrl: base });
        state.hydrated = false;
        await ensureHydrated();
        return { user: data.user, enqueued: 0, syncResult: { ok: true } };
      },
      logout: async () => {
        const sess = loadSession();
        if (sess?.refreshToken) {
          await apiFetch('/api/auth/logout', { method: 'POST', body: { refreshToken: sess.refreshToken }, token: '' }).catch(() => {});
        }
        state.hydrated = false;
        state.folders = [];
        state.notes = [];
        state.whiteboards = [];
        state.unlockedDekBytes = null;
        state.unlockedCryptoKey = null;
        saveSession(null);
        return { loggedOut: true };
      },
      now: async () => {
        if (state.isSyncing) return { skipped: true };
        state.isSyncing = true;
        state.lastError = null;
        try {
          await pullAllFromCursor(state.cursor);
          return { ok: true, cursor: state.cursor };
        } catch (err) {
          state.lastError = err.message;
          throw err;
        } finally {
          state.isSyncing = false;
        }
      },
      getConflicts: async () => [],
      resolveConflict: async () => ({ resolved: true }),
      createCloudBackup: async () => {
        return await withAuth('/api/backups', {
          method: 'POST',
          body: {
            noteCount: state.notes.length,
            snapshotJson: JSON.stringify({ createdAt: new Date().toISOString(), notes: state.notes })
          }
        });
      },
      listCloudBackups: async () => await withAuth('/api/backups'),
      restoreCloudBackup: async (id) => await withAuth(`/api/backups/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
      exportAccount: async () => await withAuth('/api/account/export'),
      deleteAccount: async () => {
        const res = await withAuth('/api/account', { method: 'DELETE' });
        saveSession(null);
        return res;
      },
      generateMcpToken: async () => await withAuth('/api/account/mcp-token', { method: 'POST' }),
      revokeMcpToken: async () => await withAuth('/api/account/mcp-token', { method: 'DELETE' })
    },
    libraries: {
      getCategories: async () => await withAuth('/api/libraries/categories'),
      getItems: async (category) => await withAuth(`/api/libraries?category=${encodeURIComponent(category)}`),
      pickAndUpload: async (category) => {
        const file = await pickFile('.excalidrawlib,.json');
        if (!file) return { canceled: true };
        const rawJson = JSON.parse(await file.text());
        const list = Array.isArray(rawJson?.libraryItems)
          ? rawJson.libraryItems
          : Array.isArray(rawJson?.library)
            ? rawJson.library
            : [];
        if (!list.length) throw new Error('Selected file contains no Excalidraw library items');
        let uploadedTotal = 0;
        for (let i = 0; i < list.length; i += 40) {
          const chunk = list.slice(i, i + 40);
          const body = Array.isArray(rawJson?.libraryItems)
            ? { category, libraryItems: chunk, replaceCategory: i === 0 }
            : { category, library: chunk, replaceCategory: i === 0 };
          const res = await withAuth('/api/libraries/upload', { method: 'POST', body });
          uploadedTotal += res.uploadedCount || chunk.length;
        }
        return { canceled: false, category, uploadedCount: uploadedTotal };
      }
    },
    vault: {
      getStatus: async () => {
        await ensureHydrated();
        return { configured: state.vaultConfigured, unlocked: Boolean(state.unlockedCryptoKey) };
      },
      setup: async (password) => {
        if (!password || password.length < 6) throw new Error('Encryption password must be at least 6 characters');
        if (state.vaultConfigured) throw new Error('Encryption vault is already configured');
        const dek = crypto.getRandomValues(new Uint8Array(32));
        const dekHex = bytesToHex(dek);
        const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const kek = await deriveKek(password, saltHex);
        const wrapped = await aesGcmEncrypt(kek, dekHex);
        await withAuth('/api/vault/escrow', {
          method: 'POST',
          body: { dekHex, passwordSalt: saltHex, wrappedDekByPassword: wrapped }
        });
        state.vaultConfigured = true;
        state.vaultMeta = { passwordSalt: saltHex, wrappedDekByPassword: wrapped };
        state.unlockedDekBytes = dek;
        state.unlockedCryptoKey = await importRawAesKey(dek);
        return { configured: true, unlocked: true };
      },
      unlock: async (password) => {
        await ensureHydrated();
        if (!state.vaultMeta?.passwordSalt || !state.vaultMeta?.wrappedDekByPassword) {
          throw new Error('Vault is not configured');
        }
        const kek = await deriveKek(password, state.vaultMeta.passwordSalt);
        let dekHex;
        try {
          dekHex = await aesGcmDecrypt(kek, state.vaultMeta.wrappedDekByPassword);
        } catch {
          throw new Error('Incorrect vault password');
        }
        const dek = hexToBytes(dekHex);
        state.unlockedDekBytes = dek;
        state.unlockedCryptoKey = await importRawAesKey(dek);
        return { configured: true, unlocked: true };
      },
      lock: async () => {
        state.unlockedDekBytes = null;
        state.unlockedCryptoKey = null;
        return { configured: state.vaultConfigured, unlocked: false };
      },
      toggleItemLock: async ({ type, id, encrypt }) => {
        if (!state.unlockedCryptoKey) throw new Error('Unlock your vault first');
        if (type === 'note') {
          const note = state.notes.find((n) => n.id === id);
          if (!note) throw new Error('Note not found');
          if (encrypt && !note.is_encrypted) {
            note.content_json = await aesGcmEncrypt(state.unlockedCryptoKey, note.content_json);
            note.content_text = '[Encrypted Note]';
            note.is_encrypted = true;
          } else if (!encrypt && note.is_encrypted) {
            note.content_json = await aesGcmDecrypt(state.unlockedCryptoKey, note.content_json);
            note.content_text = '';
            note.is_encrypted = false;
          }
          note.updated_at = new Date().toISOString();
          await pushEntity('note', note);
          return await resolveNoteView(note);
        }
        if (type === 'whiteboard') {
          const wb = state.whiteboards.find((w) => w.id === id);
          if (!wb) throw new Error('Whiteboard not found');
          if (encrypt && !wb.is_encrypted) {
            wb.scene_json = await aesGcmEncrypt(state.unlockedCryptoKey, wb.scene_json);
            wb.is_encrypted = true;
          } else if (!encrypt && wb.is_encrypted) {
            wb.scene_json = await aesGcmDecrypt(state.unlockedCryptoKey, wb.scene_json);
            wb.is_encrypted = false;
          }
          wb.updated_at = new Date().toISOString();
          await pushEntity('whiteboard', wb);
          return await resolveWhiteboardView(wb);
        }
        throw new Error('Invalid item type');
      },
      recoverWithOtp: async ({ otp, newPassword }) => {
        if (!newPassword || newPassword.length < 6) throw new Error('Encryption password must be at least 6 characters');
        const { dekHex } = await withAuth('/api/vault/recover', { method: 'POST', body: { otp } });
        const dek = hexToBytes(dekHex);
        const saltHex = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
        const kek = await deriveKek(newPassword, saltHex);
        const wrapped = await aesGcmEncrypt(kek, dekHex);
        await withAuth('/api/vault/escrow', {
          method: 'POST',
          body: { dekHex, passwordSalt: saltHex, wrappedDekByPassword: wrapped }
        });
        state.vaultConfigured = true;
        state.vaultMeta = { passwordSalt: saltHex, wrappedDekByPassword: wrapped };
        state.unlockedDekBytes = dek;
        state.unlockedCryptoKey = await importRawAesKey(dek);
        return { configured: true, unlocked: true };
      },
      requestOtp: async ({ serverUrl, email, purpose }) => {
        const sess = loadSession();
        return await apiFetch('/api/auth/otp/request', {
          method: 'POST',
          body: { email: email || sess?.user?.email, purpose },
          serverUrl: serverUrl || sess?.serverUrl || DEFAULT_SERVER_URL,
          token: ''
        });
      },
      resetAccountPassword: async ({ serverUrl, email, otp, newPassword }) => {
        return await apiFetch('/api/auth/password/reset', {
          method: 'POST',
          body: { email, otp, newPassword },
          serverUrl: serverUrl || DEFAULT_SERVER_URL,
          token: ''
        });
      }
    },
    onMenuCommand: () => () => {}
  };

  window.electronAPI = Object.freeze(api);
}
