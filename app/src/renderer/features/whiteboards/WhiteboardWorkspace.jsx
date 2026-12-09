import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { Plus, Pin, Star, Trash2, Search, PenTool, CloudDownload, Upload, X, Lock, Unlock } from 'lucide-react';
import { useAppStore } from '../../stores/useAppStore.js';
import { resolveAppearance } from '../../utils/theme.js';
import { CS_LIBRARY_ITEMS } from './csLibrary.generated.js';

if (typeof window !== 'undefined') {
  window.EXCALIDRAW_ASSET_PATH = './excalidraw-assets/';
}

export function WhiteboardWorkspace() {
  const whiteboards = useAppStore((s) => s.whiteboards);
  const selectedWhiteboardId = useAppStore((s) => s.selectedWhiteboardId);
  const activeWhiteboard = useAppStore((s) => s.activeWhiteboard);
  const selectWhiteboard = useAppStore((s) => s.selectWhiteboard);
  const createWhiteboard = useAppStore((s) => s.createWhiteboard);
  const updateWhiteboard = useAppStore((s) => s.updateWhiteboard);
  const deleteWhiteboard = useAppStore((s) => s.deleteWhiteboard);
  const whiteboardSearch = useAppStore((s) => s.whiteboardSearch);
  const setWhiteboardSearch = useAppStore((s) => s.setWhiteboardSearch);
  const whiteboardSaveStatus = useAppStore((s) => s.whiteboardSaveStatus);
  const preferences = useAppStore((s) => s.preferences);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const openSettings = useAppStore((s) => s.openSettings);
  const showToast = useAppStore((s) => s.showToast);
  const toggleItemLock = useAppStore((s) => s.toggleItemLock);
  const unlockVault = useAppStore((s) => s.unlockVault);

  const [title, setTitle] = useState('');
  const [wbPassInput, setWbPassInput] = useState('');
  const [wbUnlockErr, setWbUnlockErr] = useState('');
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [categories, setCategories] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingCats, setLoadingCats] = useState(false);
  const [loadingCatName, setLoadingCatName] = useState(null);
  const [uploadCategory, setUploadCategory] = useState('');
  const [uploading, setUploading] = useState(false);
  const excalidrawApiRef = useRef(null);
  const saveTimerRef = useRef(null);
  const lastSerializedRef = useRef('');
  const appearance = resolveAppearance(preferences.appearance);

  useEffect(() => {
    setTitle(activeWhiteboard?.title || '');
    lastSerializedRef.current = activeWhiteboard?.scene_json || '';
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [activeWhiteboard?.id]);

  const initialData = useMemo(() => {
    if (!activeWhiteboard?.scene_json) {
      return { elements: [], appState: {}, files: {}, libraryItems: CS_LIBRARY_ITEMS };
    }
    try {
      const parsed = JSON.parse(activeWhiteboard.scene_json);
      return {
        elements: Array.isArray(parsed.elements) ? parsed.elements : [],
        appState: parsed.appState && typeof parsed.appState === 'object' ? parsed.appState : {},
        files: parsed.files && typeof parsed.files === 'object' ? parsed.files : {},
        libraryItems: CS_LIBRARY_ITEMS
      };
    } catch {
      return { elements: [], appState: {}, files: {}, libraryItems: CS_LIBRARY_ITEMS };
    }
  }, [activeWhiteboard?.id]);

  const handleSceneChange = (elements, appState, files) => {
    if (!activeWhiteboard) return;
    const payload = JSON.stringify({
      elements,
      appState: {
        viewBackgroundColor: appState.viewBackgroundColor,
        gridSize: appState.gridSize ?? null
      },
      files: files || {}
    });

    if (payload === lastSerializedRef.current) return;
    lastSerializedRef.current = payload;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const targetId = activeWhiteboard.id;
    saveTimerRef.current = setTimeout(() => {
      updateWhiteboard(targetId, { sceneJson: payload });
    }, 500);
  };

  const handleTitleChange = (e) => {
    const val = e.target.value;
    setTitle(val);
    if (!activeWhiteboard) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const targetId = activeWhiteboard.id;
    saveTimerRef.current = setTimeout(() => {
      updateWhiteboard(targetId, { title: val });
    }, 350);
  };

  const openCloudLibraries = async () => {
    setCloudModalOpen(true);
    if (!syncStatus.connected || !window.electronAPI?.libraries) return;
    setLoadingCats(true);
    try {
      const res = await window.electronAPI.libraries.getCategories();
      setCategories(res.categories || []);
      setIsAdmin(Boolean(res.isAdmin));
    } catch (err) {
      showToast(`Failed to load cloud libraries: ${err.message}`, 'error');
    } finally {
      setLoadingCats(false);
    }
  };

  const handleLoadCategory = async (catName) => {
    if (!window.electronAPI?.libraries || !excalidrawApiRef.current) return;
    setLoadingCatName(catName);
    try {
      const res = await window.electronAPI.libraries.getItems(catName);
      if (res.items?.length) {
        excalidrawApiRef.current.updateLibrary({ libraryItems: res.items, merge: true });
        showToast(`Loaded ${res.items.length} "${catName}" items into Library`);
      }
    } catch (err) {
      showToast(`Load failed: ${err.message}`, 'error');
    } finally {
      setLoadingCatName(null);
    }
  };

  const handleAdminUpload = async (e) => {
    e.preventDefault();
    if (!uploadCategory.trim() || !window.electronAPI?.libraries) return;
    setUploading(true);
    try {
      const res = await window.electronAPI.libraries.pickAndUpload(uploadCategory.trim());
      if (!res.canceled) {
        showToast(`Uploaded ${res.uploadedCount} items to "${res.category}"`);
        setUploadCategory('');
        const cats = await window.electronAPI.libraries.getCategories();
        setCategories(cats.categories || []);
      }
    } catch (err) {
      showToast(`Upload failed: ${err.message}`, 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="app-workspace">
      {!preferences.notesListCollapsed && (
        <aside className="pane pane-list" style={{ width: 264 }}>
          <div className="list-header">
            <div className="list-title-row">
              <div>
                <h2 className="list-title">Whiteboards</h2>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)' }}>
                  {whiteboards.length} {whiteboards.length === 1 ? 'board' : 'boards'}
                </span>
              </div>
              <button className="toolbar-btn" onClick={createWhiteboard} title="New Whiteboard" aria-label="New Whiteboard">
                <Plus size={16} />
              </button>
            </div>
            <div className="search-box">
              <Search size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
              <input
                type="text"
                placeholder="Search whiteboards..."
                value={whiteboardSearch}
                onChange={(e) => setWhiteboardSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="notes-scroll">
            {whiteboards.length === 0 ? (
              <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 13 }}>
                No whiteboards yet.
              </div>
            ) : (
              whiteboards.map((wb) => (
                <div
                  key={wb.id}
                  className={`note-row ${wb.id === selectedWhiteboardId ? 'is-selected' : ''}`}
                  onClick={() => selectWhiteboard(wb.id)}
                >
                  <div className="note-row-title">
                    {wb.is_pinned && <Pin size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                    {wb.is_favorite && <Star size={12} style={{ color: 'var(--warning)', flexShrink: 0 }} />}
                    <PenTool size={12} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {wb.title?.trim() || 'Untitled Whiteboard'}
                    </span>
                  </div>
                  <div className="note-row-meta">
                    <span>{new Date(wb.updated_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      <main className="pane pane-canvas" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {!activeWhiteboard ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--text-tertiary)' }}>
            <PenTool size={32} />
            <div style={{ fontSize: 15, fontWeight: 500 }}>No Whiteboard Selected</div>
            <button className="btn-primary" onClick={createWhiteboard}>
              Create New Whiteboard
            </button>
          </div>
        ) : (
          <>
            <div className="canvas-header" style={{ padding: '8px 16px' }}>
              <input
                type="text"
                value={title}
                onChange={handleTitleChange}
                placeholder="Whiteboard Title"
                style={{
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  fontSize: 15,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  flex: 1,
                  minWidth: 160
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                  {whiteboardSaveStatus === 'saving' ? 'Saving...' : whiteboardSaveStatus === 'error' ? 'Save error' : 'Saved'}
                </span>
                <button
                  className="toolbar-btn"
                  onClick={openCloudLibraries}
                  title="Browse & Load Cloud Icon Libraries"
                >
                  <CloudDownload size={14} />
                  <span>Cloud Libraries</span>
                </button>
                <button
                  className={`toolbar-btn ${activeWhiteboard.is_encrypted ? 'is-active' : ''}`}
                  onClick={() => toggleItemLock('whiteboard', activeWhiteboard.id, !activeWhiteboard.is_encrypted)}
                  title={activeWhiteboard.is_encrypted ? 'Remove Whiteboard Encryption' : 'Encrypt Whiteboard'}
                >
                  {activeWhiteboard.is_encrypted ? <Lock size={14} /> : <Unlock size={14} />}
                </button>
                <button
                  className={`toolbar-btn ${activeWhiteboard.is_pinned ? 'is-active' : ''}`}
                  onClick={() => updateWhiteboard(activeWhiteboard.id, { isPinned: !activeWhiteboard.is_pinned })}
                  title="Pin Whiteboard"
                >
                  <Pin size={14} />
                </button>
                <button
                  className={`toolbar-btn ${activeWhiteboard.is_favorite ? 'is-active' : ''}`}
                  onClick={() => updateWhiteboard(activeWhiteboard.id, { isFavorite: !activeWhiteboard.is_favorite })}
                  title="Favorite Whiteboard"
                >
                  <Star size={14} />
                </button>
                <button
                  className="toolbar-btn"
                  onClick={() => deleteWhiteboard(activeWhiteboard.id)}
                  title="Delete Whiteboard"
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              {activeWhiteboard.locked ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setWbUnlockErr('');
                      try {
                        await unlockVault(wbPassInput);
                        setWbPassInput('');
                      } catch (err) {
                        setWbUnlockErr(err.message);
                      }
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 10,
                      maxWidth: 320,
                      width: '100%',
                      padding: 24,
                      borderRadius: 14,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-hairline)'
                    }}
                  >
                    <Lock size={28} style={{ color: 'var(--accent)' }} />
                    <div style={{ fontWeight: 600, fontSize: 15 }}>Whiteboard is Locked</div>
                    <input
                      type="password"
                      placeholder="Enter vault password"
                      value={wbPassInput}
                      onChange={(e) => setWbPassInput(e.target.value)}
                      required
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-input)'
                      }}
                    />
                    {wbUnlockErr && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{wbUnlockErr}</div>}
                    <button type="submit" className="btn-primary" style={{ width: '100%' }}>
                      Unlock Whiteboard
                    </button>
                    <button type="button" className="toolbar-btn" style={{ fontSize: 12 }} onClick={() => openSettings('sync')}>
                      Forgot password? Reset via Email OTP
                    </button>
                  </form>
                </div>
              ) : (
                <Excalidraw
                  key={activeWhiteboard.id}
                  theme={appearance}
                  initialData={initialData}
                  onChange={handleSceneChange}
                  excalidrawAPI={(api) => {
                    excalidrawApiRef.current = api;
                    api.updateLibrary({ libraryItems: CS_LIBRARY_ITEMS, merge: true });
                  }}
                />
              )}
            </div>
          </>
        )}
      </main>

      {cloudModalOpen && (
        <div className="modal-backdrop" onClick={() => setCloudModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 18px',
                borderBottom: '1px solid var(--border-hairline)'
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 15 }}>Cloud Icon Libraries</div>
              <button className="bubble-btn" onClick={() => setCloudModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
              {!syncStatus.connected ? (
                <div style={{ textAlign: 'center', padding: 20 }}>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
                    Sign in to access 960+ categorized AWS, GCP, System Design, Database, and UI icon libraries from the cloud.
                  </p>
                  <button
                    className="btn-primary"
                    onClick={() => {
                      setCloudModalOpen(false);
                      openSettings('sync');
                    }}
                  >
                    Sign In / Create Account
                  </button>
                </div>
              ) : (
                <>
                  {isAdmin && (
                    <form
                      onSubmit={handleAdminUpload}
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--accent-soft)',
                        border: '1px solid var(--border-hairline)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        Admin Upload (.excalidrawlib)
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          required
                          placeholder="Category name (e.g. Kubernetes, Azure)"
                          value={uploadCategory}
                          onChange={(e) => setUploadCategory(e.target.value)}
                          style={{
                            flex: 1,
                            padding: '6px 10px',
                            borderRadius: 6,
                            border: '1px solid var(--border-strong)',
                            background: 'var(--bg-elevated)',
                            fontSize: 12.5
                          }}
                        />
                        <button type="submit" className="btn-primary" disabled={uploading}>
                          <Upload size={13} style={{ marginRight: 5 }} />
                          {uploading ? 'Uploading...' : 'Select & Upload'}
                        </button>
                      </div>
                    </form>
                  )}

                  {loadingCats ? (
                    <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-tertiary)' }}>
                      Loading categories...
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {categories.map((c) => (
                        <div
                          key={c.category}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '10px 12px',
                            borderRadius: 8,
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-hairline)'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13.5 }}>{c.category}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                              {c.count} items
                            </div>
                          </div>
                          <button
                            className="btn-secondary"
                            disabled={loadingCatName === c.category}
                            onClick={() => handleLoadCategory(c.category)}
                          >
                            {loadingCatName === c.category ? 'Loading...' : 'Load into Library'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
