import React, { useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { useAppStore } from './stores/useAppStore.js';
import { applyThemeAttributes } from './utils/theme.js';
import { getWebSession } from './utils/webBridge.js';
import { WebAuthScreen } from './components/WebAuthScreen.jsx';
import { TopToolbar } from './components/TopToolbar.jsx';
import { Sidebar } from './features/navigation/Sidebar.jsx';
import { NotesList } from './features/notes/NotesList.jsx';
import { NoteEditor } from './features/editor/NoteEditor.jsx';
import { WhiteboardWorkspace } from './features/whiteboards/WhiteboardWorkspace.jsx';
import { SettingsModal } from './features/settings/SettingsModal.jsx';

export function App() {
  const initialize = useAppStore((s) => s.initialize);
  const workspaceMode = useAppStore((s) => s.workspaceMode);
  const preferences = useAppStore((s) => s.preferences);
  const setPreference = useAppStore((s) => s.setPreference);
  const createNote = useAppStore((s) => s.createNote);
  const setFindOpen = useAppStore((s) => s.setFindOpen);
  const openSettings = useAppStore((s) => s.openSettings);
  const triggerSync = useAppStore((s) => s.triggerSync);
  const syncConnected = useAppStore((s) => s.syncStatus.connected);
  const toast = useAppStore((s) => s.toast);

  const [sidebarWidth, setSidebarWidth] = useState(224);
  const [listWidth, setListWidth] = useState(276);
  const [dragging, setDragging] = useState(null);
  const [authenticated, setAuthenticated] = useState(() => Boolean(getWebSession()?.accessToken));
  const searchInputRef = useRef(null);

  useEffect(() => {
    const onAuthChanged = (e) => {
      setAuthenticated(Boolean(e.detail));
    };
    window.addEventListener('notes-web:auth-changed', onAuthChanged);
    return () => window.removeEventListener('notes-web:auth-changed', onAuthChanged);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    initialize().then(() => {
      if (window.innerWidth <= 1024) {
        useAppStore.setState((s) => ({
          preferences: { ...s.preferences, sidebarCollapsed: true }
        }));
      }
    });

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      const prefs = useAppStore.getState().preferences;
      if (prefs.appearance === 'system') {
        applyThemeAttributes(prefs.designLanguage, 'system');
      }
    };
    media.addEventListener('change', onMediaChange);

    const unsubMax = window.electronAPI?.window.onMaximizedChange((isMax) => {
      useAppStore.setState({ isMaximized: isMax });
    });

    const unsubMenu = window.electronAPI?.onMenuCommand((cmd) => {
      if (cmd === 'new-note') createNote();
      if (cmd === 'toggle-sidebar') {
        const cur = useAppStore.getState().preferences.sidebarCollapsed;
        setPreference('sidebarCollapsed', !cur);
      }
      if (cmd === 'find-in-note') setFindOpen(true);
      if (cmd === 'focus-search') searchInputRef.current?.focus();
      if (cmd === 'open-settings') openSettings('appearance');
    });

    const onKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'n' && !e.shiftKey) {
        e.preventDefault();
        createNote();
      } else if (e.key === '\\' && !e.shiftKey) {
        e.preventDefault();
        const cur = useAppStore.getState().preferences.sidebarCollapsed;
        setPreference('sidebarCollapsed', !cur);
      } else if (e.key === '\\' && e.shiftKey) {
        e.preventDefault();
        const cur = useAppStore.getState().preferences.notesListCollapsed;
        setPreference('notesListCollapsed', !cur);
      } else if (e.key.toLowerCase() === 'f' && !e.shiftKey) {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key.toLowerCase() === 'f' && e.shiftKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === ',') {
        e.preventDefault();
        openSettings('appearance');
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onWheel = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      media.removeEventListener('change', onMediaChange);
      unsubMax?.();
      unsubMenu?.();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [authenticated]);

  useEffect(() => {
    if (preferences.sidebarWidth) setSidebarWidth(preferences.sidebarWidth);
    if (preferences.notesListWidth) setListWidth(preferences.notesListWidth);
  }, [preferences.sidebarWidth, preferences.notesListWidth]);

  // Configurable Auto-Sync (1, 2, or 3 minutes) when signed in
  useEffect(() => {
    if (!syncConnected || !preferences.autoSyncEnabled) return;
    const mins = [1, 2, 3].includes(Number(preferences.autoSyncIntervalMinutes))
      ? Number(preferences.autoSyncIntervalMinutes)
      : 1;
    const intervalMs = mins * 60 * 1000;

    const initialTimer = setTimeout(() => {
      triggerSync({ silent: true });
    }, 2000);

    const intervalId = setInterval(() => {
      triggerSync({ silent: true });
    }, intervalMs);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalId);
    };
  }, [syncConnected, preferences.autoSyncEnabled, preferences.autoSyncIntervalMinutes]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e) => {
      if (dragging.type === 'sidebar') {
        const next = Math.min(340, Math.max(180, dragging.startW + (e.clientX - dragging.startX)));
        setSidebarWidth(next);
      } else if (dragging.type === 'list') {
        const next = Math.min(420, Math.max(220, dragging.startW + (e.clientX - dragging.startX)));
        setListWidth(next);
      }
    };
    const onUp = () => {
      if (dragging.type === 'sidebar') setPreference('sidebarWidth', sidebarWidth);
      if (dragging.type === 'list') setPreference('notesListWidth', listWidth);
      setDragging(null);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, sidebarWidth, listWidth]);

  if (!authenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <WebAuthScreen onAuthenticated={() => setAuthenticated(true)} />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <TopToolbar />
        {workspaceMode === 'whiteboards' ? (
          <WhiteboardWorkspace />
        ) : (
          <div className="app-workspace">
            {!preferences.sidebarCollapsed && (
              <>
                <div
                  className="mobile-drawer-backdrop"
                  onClick={() => setPreference('sidebarCollapsed', true)}
                />
                <Sidebar width={sidebarWidth} />
                <div
                  className={`pane-resizer resizer-sidebar ${dragging?.type === 'sidebar' ? 'is-dragging' : ''}`}
                  onMouseDown={(e) => setDragging({ type: 'sidebar', startX: e.clientX, startW: sidebarWidth })}
                />
              </>
            )}

            {!preferences.notesListCollapsed && (
              <>
                <NotesList width={listWidth} searchInputRef={searchInputRef} />
                <div
                  className={`pane-resizer ${dragging?.type === 'list' ? 'is-dragging' : ''}`}
                  onMouseDown={(e) => setDragging({ type: 'list', startX: e.clientX, startW: listWidth })}
                />
              </>
            )}

            <NoteEditor />
          </div>
        )}

        <SettingsModal />

        {toast && (
          <div
            style={{
              position: 'fixed',
              bottom: 18,
              right: 20,
              padding: '9px 14px',
              borderRadius: 10,
              background: 'var(--popover-bg)',
              backdropFilter: 'var(--glass-blur)',
              border: 'var(--glass-border)',
              boxShadow: 'var(--shadow-md)',
              fontSize: 13,
              fontWeight: 500,
              zIndex: 'var(--z-toast)',
              color: toast.type === 'error' ? 'var(--danger)' : 'var(--text-primary)'
            }}
          >
            {toast.message}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
